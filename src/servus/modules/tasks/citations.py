"""Readable source references for task prompts and results.

Document excerpts carry stable internal labels such as ``[D:<document id>:<digest>:<n>]``.
Small models copy them verbatim into tables, so tasks show the model, and the person,
short numbered references that match the position in the run's source list.
"""

import copy
import re

# A document label the model copied, shortened or left without brackets.
_DOCUMENT_LABEL = re.compile(r"(?<![\w\[])\[?D:([0-9a-f]{8,32})(?::[0-9a-f]*)*\]?")
_NUMBERED = re.compile(r"\[\d+\]")


def _core(label):
    return str(label or "").strip().removeprefix("[").removesuffix("]").strip()


def number_sources(sources):
    """Return sources labelled [1], [2], … keeping the original label as ``internal_citation``."""
    if any("internal_citation" in source for source in sources):
        return sources
    numbered = []
    for index, source in enumerate(sources, 1):
        row = copy.deepcopy(source)
        row["internal_citation"] = str(row.get("citation") or "")
        row["citation"] = f"[{index}]"
        numbered.append(row)
    return numbered


def readable_text(text, sources):
    """Replace every known internal label in text with its numbered reference."""
    if not text or not sources:
        return text
    labels, documents = {}, {}
    for source in sources:
        core = _core(source.get("internal_citation"))
        if core and not _NUMBERED.fullmatch(f"[{core}]"):
            labels.setdefault(core, source["citation"])
        if source.get("document_id"):
            documents.setdefault(str(source["document_id"]), source["citation"])
    if labels:
        ordered = sorted(labels, key=len, reverse=True)
        bracketed = "|".join(rf"\[\s*{re.escape(core)}\s*\]" for core in ordered)
        # Unbracketed copies are replaced only when the label is too distinctive to be ordinary text.
        bare = "|".join(rf"(?<![\w\[]){re.escape(core)}(?!\w)" for core in ordered if len(core) >= 12)
        pattern = re.compile("|".join(part for part in (bracketed, bare) if part))
        text = pattern.sub(lambda match: labels[_core(match.group(0))], text)

    def document(match):
        prefix = match.group(1)
        return next((label for identity, label in documents.items() if identity.startswith(prefix)), "")

    return _DOCUMENT_LABEL.sub(document, text)


def readable_inputs(inputs):
    """Number the sources of acquired task inputs and rewrite their labels in the prompt text."""
    sources = number_sources(inputs["sources"])
    if sources is inputs["sources"]:
        return inputs
    return {**inputs, "sources": sources, "text": readable_text(inputs["text"], sources)}


def readable_run(run):
    """Present a stored run without internal labels, including runs saved before numbering."""
    sources = run.get("sources") or []
    result = run.get("result")
    if not sources:
        return run
    numbered = number_sources(sources)
    shown = {**run, "sources": numbered}
    if isinstance(result, dict) and isinstance(result.get("text"), str):
        shown["result"] = {**result, "text": readable_text(result["text"], numbered)}
    return shown
