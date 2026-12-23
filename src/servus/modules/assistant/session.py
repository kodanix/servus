"""One bounded tool loop for chats and saved workflow agents.

The model speaks its own native tool-call format. Text it writes appears while it is written;
a tool that fails is explained to the model, which may correct itself or answer honestly.
"""

import copy
import hashlib
import json
import re
import time

from servus.core.assistant_limits import DEFAULT_ASSISTANT_STEPS
from servus.core.config import Cancelled, OutcomeUnknown, UserError
from servus.core.identity import now, uid
from servus.modules.assistant.context import RESULT_CHARACTERS, tool_result_content
from servus.modules.assistant.toolset import MORE

# Small local models often need a second and third try at a tool's arguments.
MAX_FAILURES = 5
# How often a model that stops too early is asked to go on.
MAX_REMINDERS = 3
PROMISED = (
    "You only said what you will do; nothing happened yet. Call the tool for it now. "
    "If everything is already done, just say so."
)
HONEST = "Stop here. Tell me briefly and honestly what did not work, why, and what I could try."
# Longest wait for one started job, such as a model download on a slow connection.
MAX_JOB_WAIT = 6 * 3600
SEARCH_UNAVAILABLE = (
    "Web search did not return anything useful, so I could not look this up. "
    "Give me the address of a page and I will read it, or try again in a few minutes."
)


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
        if outcome.get("lane") == "provider" and outcome["status"] == "running":
            raise OutcomeUnknown(
                "Stopped. The online service had already started and may still charge for this reply."
            ) from None
        raise
    except UserError:
        manager.cancel(job_id)
        raise
    manager.cancel(job_id)
    if manager.outcome(job_id).get("lane") in {"container", "provider", "tool"}:
        raise OutcomeUnknown("The external task exceeded its wait limit. Check its outcome before retrying.")
    raise UserError("The task reached its time limit and was stopped.")


def started_job(result):
    """The job a tool started, when its result is one."""
    if not isinstance(result, dict):
        return None
    if result.get("job_id"):
        return result["job_id"]
    return result.get("id") if result.get("status") in {"queued", "running"} and result.get("kind") else None


def spoken_call(text, known):
    """A tool call written as plain text, alone or between other words.

    Small models sometimes forget the markers around a call, or copy how an earlier one looked.
    """
    decoder = json.JSONDecoder()
    start = text.find("{")
    while start >= 0:
        try:
            value, length = decoder.raw_decode(text[start:])
        except ValueError:
            start = text.find("{", start + 1)
            continue
        if isinstance(value.get("function"), dict):
            value = value["function"]
        name = next((value[key] for key in ("name", "tool", "function") if value.get(key)), None)
        arguments = value.get("arguments", value.get("parameters"))
        if isinstance(name, str) and name in known and isinstance(arguments, dict):
            return {"id": "", "name": name, "arguments": json.dumps(arguments, ensure_ascii=False)}
        start = text.find("{", start + length)
    return None


# How a small model ends a reply when it means to go on but calls nothing: "Let me try again."
ANNOUNCED = re.compile(
    r"\b(?:let me|let's|i(?:'|’)ll|i will|i(?:'|’)m going to|i am going to|i(?:'|’)m now|now i|next,? i)\s+(?!know\b)"
    r"(?:\w+\s+){0,2}?(?:try|retry|do|search|look|download|get|fetch|create|make|generate|set|fix|check|find|"
    r"adjust|start|run|use|open|read|add|call|install|prepare|proceed|continue|switch|change|build|write)\b"
    r"|\b(?:one moment|please wait|hold on|just a (?:moment|second))\b"
    r"|\b(?:máris|azonnal|rögtön|mindjárt)\s+\w+(?:om|em|öm|ok|ek|ök)\b|\b(?:megpróbálom|újrapróbálom|hadd)\b"
    r"|\b(?:voy a|déjame|permíteme|je vais|laissez-moi|vou|deixe-me)\s+\w+(?:r|re)\b|\b(?:сейчас я|позвольте|давайте я)\b",
    re.IGNORECASE,
)


def announces(content):
    """Whether a reply ends with something the model is about to do instead of doing it."""
    ending = re.split(r"(?<=[.!?…])\s+|\n+", content.strip())[-2:]
    return bool(ANNOUNCED.search(" ".join(ending)))


# Requests that only a tool can fulfil. Small models sometimes just say that they did it.
NEEDS_TOOL = (
    (
        "remember",
        r"^\W*(please\s+)?(remember|don.t forget|keep in mind|jegyezd meg|recuerda|souviens|retiens|lembre|"
        r"记住|याद रख|تذكر|মনে রাখ|запомни|یاد رکھ)",
    ),
    ("create_spreadsheet", r"\b(make|create|build|készíts|csinálj|crea|haz|crée|crie|сделай|создай)\b.*\bexcel\b"),
    ("create_document", r"\b(make|create|write|készíts|írj|crea|escribe|crée|écris|crie|escreva|напиши|создай)\b.*\b(word|docx|pdf)\b"),
    ("create_presentation", r"\b(make|create|készíts|crea|crée|crie|создай)\b.*\b(powerpoint|pptx|presentation|slides)\b"),
    (
        "make_project",
        r"\b(make|create|build|set up|készíts|csinálj|hozz létre|crea|crée|crie|сделай|создай)\b.*"
        r"(proje[ck]t|proyecto|projet|projeto|проект)",
    ),
)  # fmt: skip


# Steps on the way to a result, never the result itself.
PREPARING = {"web_search", "web_read", "download_model", "list_library", "read_file", "more_tools"}


def forgotten_step(request, actions, known):
    """What to tell a model that answered before the work was done, or None."""
    if actions and actions[-1]["status"] == "failed":
        return (
            f"{actions[-1]['tool']} did not work and nothing was done after it. Call a tool now to get it done. "
            "If that is impossible, say plainly that it did not work and why."
        )
    if not {action["tool"] for action in actions} <= PREPARING:
        return None
    for name, pattern in NEEDS_TOOL:
        if name in known and re.search(pattern, request.strip(), re.IGNORECASE | re.DOTALL):
            return f"You have not done it yet. Call the {name} tool now."
    return None


PROJECT = re.compile(
    r"proje[ck]t|proyecto|projeto|projet|проект|项目|प्रोजेक्ट|مشروع|প্রকল্প|প্রজেক্ট|پروجیکٹ|"
    r"generator|generátor|generador|générateur|gerador|генератор|生成器",
    re.I,
)
DOWNLOAD = re.compile(
    r"download|install|letölt|tölts|descarg|instal|télécharg|baix|transfer|скача|загруз|установ|下载|安装|"
    r"डाउनलोड|تنزيل|تحميل|نزّل|حمّل|ডাউনলোড|ڈاؤن لوڈ",
    re.I,
)
OFFICE = re.compile(
    r"powerpoint|pptx|presentation|prezent|présentation|presenta|apresenta|slide|dia|презентац|слайд|演示|幻灯|"
    r"word|docx|pdf|docum|dokument|документ|letter|levél|文档",
    re.I,
)


def better_tool(request, name, arguments, known):
    """A hint for a model that reached for the wrong tool. Given once; it may still decide otherwise."""
    if "make_project" not in known:
        return None
    if name == "web_search" and (PROJECT.search(request) or DOWNLOAD.search(request)):
        if re.search(r"\b(?:models?|loras?|checkpoints?|hugging ?face)\b", str(arguments), re.I):
            return (
                "web_search finds web pages, not AI models. make_project finds and downloads an image model and "
                "sets up a project with it; download_model finds and downloads any model. Call one of them now."
            )
    wrong = name == "create_image" or (
        name in {"create_presentation", "create_document"} and not OFFICE.search(request)
    )
    if wrong and PROJECT.search(request):
        return (
            "If the user wants a project or an image generator, call make_project instead. "
            f"If they really want only this, call {name} again."
        )
    return None


class ToolSession:
    def __init__(
        self,
        engine,
        model,
        messages,
        context,
        toolset,
        invoke,
        *,
        on_step=None,
        on_text=None,
        on_context=None,
        check=None,
        max_steps=DEFAULT_ASSISTANT_STEPS,
        max_seconds=300,
        request_prefix=None,
        result_characters=RESULT_CHARACTERS,
    ):
        self.engine, self.model, self.context, self.toolset = engine, model, context, toolset
        self.messages = copy.deepcopy(messages)
        self.invoke = invoke
        self.on_step, self.on_text, self.on_context, self.check = on_step, on_text, on_context, check
        self.max_steps = max_steps
        self.deadline = time.monotonic() + max_seconds
        self.prefix = request_prefix or context.record["id"]
        self.result_characters = result_characters
        self.actions, self.cached = [], {}

    def guard(self):
        self.context.check()
        if self.check:
            self.check()

    def notify(self):
        if self.on_step:
            self.on_step(copy.deepcopy(self.actions))

    def show(self, content):
        # A tool call written as text is for Servus, not for the person.
        if self.on_text and content:
            shown = re.split(r"```(?:json)?\s*\{|<tool", content, maxsplit=1)[0].rstrip()
            if shown and not shown.lstrip().startswith("{"):
                self.on_text(shown)

    def think(self, tools, note=None):
        """One model turn as its own job on the lane the model needs."""
        # The note goes last, so everything before it stays in the engine's memory.
        messages = [*self.messages, {"role": "user", "content": note}] if note else list(self.messages)

        def turn(child):
            return self.engine.converse(
                self.model,
                messages,
                tools,
                child,
                lambda content, _usage: self.show(content),
            )

        lane = self.engine.lane(self.model) if hasattr(self.engine, "lane") else "compute"
        with self.context.manager.child_scope(self.context.record["id"]):
            job = self.context.manager.submit("text", "Thinking", turn, lane=lane)
        done = wait_job(job["id"], self.context, self.deadline)
        if self.on_context and done.get("assistant_context"):
            self.on_context(done["assistant_context"])
        return done["result"]

    def act(self, name, arguments):
        """Run one tool as a cancellable job and wait for whatever it started."""
        action = {
            "id": uid(),
            "tool": name,
            "arguments": arguments,
            "status": "running",
            "created_at": now(),
        }
        self.actions.append(action)
        self.notify()
        try:
            name, arguments = self.toolset.resolve(name, arguments)
            action.update(tool=name, arguments=arguments)
            self.guard()
            if name == MORE["name"]:
                result = self.toolset.find(arguments)
            else:
                result = self.dispatch(action, name, arguments)
            action.update(status="completed", result=result, finished_at=now())
        except OutcomeUnknown:
            action.update(status="outcome_unknown", finished_at=now())
            self.notify()
            raise
        except UserError as exc:
            action.update(status="failed", error=str(exc), finished_at=now())
            result = {
                "error": str(exc),
                "next": "Call the tool again with other arguments, or tell the user plainly that it did not work.",
            }
        self.notify()
        return action, result

    def dispatch(self, action, name, arguments):
        fingerprint = hashlib.sha256(json.dumps([name, arguments], sort_keys=True).encode()).hexdigest()
        # Repeating the very same change or search would only repeat its effect or its failure.
        reusable = self.toolset.allowed[name].get("mutates") or name == "web_search"
        if reusable and fingerprint in self.cached:
            action["reused"] = True
            return self.cached[fingerprint]
        request_id = f"{self.prefix}:{fingerprint[:20]}"

        def call(child):
            child.check()
            if self.check:
                self.check()
            with child.manager.child_scope(child.record["id"]):
                return self.invoke(name, copy.deepcopy(arguments), request_id)

        with self.context.manager.child_scope(self.context.record["id"]):
            dispatched = self.context.manager.submit("tool-call", "Running " + name, call, lane="tool")
        action["dispatch_job_id"] = dispatched["id"]
        self.notify()
        result = wait_job(dispatched["id"], self.context, self.deadline)["result"]
        child_id = started_job(result)
        if child_id:
            action["job_id"] = child_id
            self.notify()
            # A download or a generation takes as long as it takes. Its waiting time is
            # not the model's working time, so it must not use up the run's time limit.
            waited = time.monotonic()
            result = {"job": wait_job(child_id, self.context, waited + MAX_JOB_WAIT)}
            self.deadline += time.monotonic() - waited
        if reusable:
            self.cached[fingerprint] = result
        return result

    def remember_calls(self, reply, calls):
        self.messages.append(
            {
                "role": "assistant",
                "content": reply.get("content") or "",
                "tool_calls": [
                    {
                        "id": call["id"],
                        "type": "function",
                        "function": {"name": call["name"], "arguments": call["arguments"]},
                    }
                    for call in calls
                ],
            }
        )

    def remember_result(self, call, result):
        if isinstance(result, dict) and set(result) == {"job"}:
            result = result["job"].get("result")
        self.messages.append(
            {
                "role": "tool",
                "tool_call_id": call["id"],
                "name": call["name"],
                "content": tool_result_content(result, self.result_characters),
            }
        )

    def finished(self, content, **extra):
        # Small models invent placeholder links. The words stay, the dead link goes.
        content = re.sub(r"\[([^\]]+)\]\(https?://(?:www\.)?example\.(?:com|org)[^)]*\)", r"\1", content)
        return {"content": content, "actions": self.actions, **extra}

    def summary(self):
        done = sum(action["status"] == "completed" for action in self.actions)
        return f"I stopped here. {done} of {len(self.actions)} steps worked; open the steps above to see each result."

    def closing(self, note, **extra):
        """A last answer without tools, so a run always ends with words and never with an error."""
        try:
            content = (self.think([], note).get("content") or "").strip()
        except (Cancelled, OutcomeUnknown):
            raise
        except UserError:
            content = ""
        return self.finished(content or self.summary(), **extra)

    def run(self):
        failures, reminders, hinted = 0, 0, False
        request = next((m["content"] for m in reversed(self.messages) if m["role"] == "user"), "")
        tools = self.toolset.definitions()
        names = {tool["function"]["name"] for tool in tools}
        for step in range(self.max_steps):
            self.guard()
            if time.monotonic() >= self.deadline:
                return self.finished(self.summary(), finish_reason="time_limit")
            reply = self.think(tools)
            calls = reply.get("tool_calls") or []
            if not calls:
                spoken = spoken_call(reply.get("content") or "", names)
                if spoken:
                    calls, reply = [spoken], {"content": ""}
            if not calls:
                content = (reply.get("content") or "").strip()
                missing = None
                if announces(content):
                    missing = reminders < MAX_REMINDERS and PROMISED
                elif not reminders:
                    missing = forgotten_step(str(request), self.actions, names)
                if content and missing:
                    reminders += 1
                    self.messages += [
                        {"role": "assistant", "content": content},
                        {"role": "user", "content": missing},
                    ]
                    continue
                if content and self.actions and announces(content):
                    # It keeps promising. An honest account is worth more than another promise.
                    return self.closing(HONEST)
                if content:
                    return self.finished(content)
                if step and self.actions:
                    return self.closing("Tell me in one or two sentences what you did and what came out.")
                failures += 1
                if failures >= 2:
                    raise UserError("The model gave an empty answer. Try again, or choose another model.")
                continue
            for index, call in enumerate(calls):
                call["id"] = call.get("id") or f"call_{step}_{index}"
            self.remember_calls(reply, calls)
            for call in calls:
                try:
                    arguments = json.loads(call["arguments"] or "{}")
                    if not isinstance(arguments, dict):
                        raise ValueError
                except ValueError:
                    failures += 1
                    self.remember_result(
                        call, {"error": "The arguments were not valid JSON. Send them again."}
                    )
                    continue
                hint = None if hinted else better_tool(str(request), call["name"], arguments, names)
                if hint:
                    hinted = True
                    self.remember_result(call, {"error": hint})
                    continue
                action, result = self.act(call["name"], arguments)
                failures = failures + 1 if action["status"] == "failed" else 0
                if isinstance(result, dict) and result.get("confirmation_required"):
                    return self.finished(
                        result.get("message", "Waiting for confirmation in Servus."),
                        approval_id=result.get("approval_id"),
                        awaiting_confirmation=True,
                    )
                if (
                    action.get("reused")
                    and action["tool"] == "web_search"
                    and isinstance(result, dict)
                    and result.get("status") == "unavailable"
                ):
                    return self.finished(SEARCH_UNAVAILABLE)
                self.remember_result(call, result)
            if failures >= MAX_FAILURES:
                return self.closing(HONEST)
        return self.closing(
            "Stop here, the step limit is reached. Tell me what is done and what is still missing. "
            "Do not say that unfinished work succeeded.",
            finish_reason="step_limit",
            step_limit=self.max_steps,
        )


def run_tool_session(*args, **options):
    return ToolSession(*args, **options).run()
