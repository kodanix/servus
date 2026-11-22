"""Opt-in, deterministic edits restricted to the current dictated text."""

import re
import unicodedata

from servus.core.config import UserError

PARAGRAPHS = (
    "new paragraph",
    "új bekezdés",
    "nuevo párrafo",
    "nouveau paragraphe",
    "neuer Absatz",
    "novo parágrafo",
    "новый абзац",
    "新段落",
    "فقرة جديدة",
    "नया पैराग्राफ",
    "নতুন অনুচ্ছেদ",
    "نیا پیراگراف",
)
DELETE_SENTENCE = (
    "delete last sentence",
    "utolsó mondat törlése",
    "eliminar última frase",
    "supprimer la dernière phrase",
    "letzten Satz löschen",
    "apagar última frase",
    "удалить последнее предложение",
    "删除上一句",
    "احذف الجملة الأخيرة",
    "अंतिम वाक्य हटाएं",
    "শেষ বাক্য মুছুন",
    "آخری جملہ حذف کریں",
)
COMMANDS = re.compile(
    r"(" + "|".join(re.escape(phrase) for phrase in PARAGRAPHS + DELETE_SENTENCE) + r")[.!?。！？]?",
    re.IGNORECASE,
)
PARAGRAPH_KEYS = {phrase.casefold() for phrase in PARAGRAPHS}
COMMAND_HELP = {
    language: {"paragraph": paragraph, "delete_sentence": delete_sentence}
    for language, paragraph, delete_sentence in zip(
        ("en", "hu", "es", "fr", "de", "pt", "ru", "zh", "ar", "hi", "bn", "ur"),
        PARAGRAPHS,
        DELETE_SENTENCE,
        strict=True,
    )
}


def word_character(character):
    return character.isalnum() or character == "_" or unicodedata.category(character).startswith("M")


def needs_boundary(character):
    # Han, kana and Hangul text does not consistently separate words with spaces.
    return word_character(character) and unicodedata.east_asian_width(character) != "W"


def correct_vocabulary(text, corrections):
    values = {item.heard.casefold(): item.replacement for item in corrections}
    if not values:
        return text
    # Case folding can expand one character (for example ß -> ss). Keep an
    # index map so replacements preserve the exact surrounding original text.
    folded, positions = [], []
    for index, character in enumerate(text):
        folded.append(character.casefold())
        positions.extend([index] * len(folded[-1]))
    pattern = "|".join(re.escape(key) for key in sorted(values, key=len, reverse=True))
    output, cursor = [], 0
    for match in re.finditer(pattern, "".join(folded)):
        start, end = match.span()
        if (start and positions[start - 1] == positions[start]) or (
            end < len(positions) and positions[end - 1] == positions[end]
        ):
            continue
        original_start, original_end = positions[start], positions[end - 1] + 1
        if needs_boundary(match.group()[0]) and original_start and word_character(text[original_start - 1]):
            continue
        if (
            needs_boundary(match.group()[-1])
            and original_end < len(text)
            and word_character(text[original_end])
        ):
            continue
        output.extend((text[cursor:original_start], values[match.group()]))
        cursor = original_end
    return "".join(output) + text[cursor:]


def format_text(text, settings):
    if settings.voice_commands:
        output, cursor = "", 0
        for match in COMMANDS.finditer(text):
            phrase = match.group(1)
            if needs_boundary(phrase[0]) and match.start() and word_character(text[match.start() - 1]):
                continue
            if needs_boundary(phrase[-1]) and match.end(1) < len(text) and word_character(text[match.end(1)]):
                continue
            output += text[cursor : match.start()]
            if match.group(1).casefold() in PARAGRAPH_KEYS:
                output = output.rstrip() + "\n\n"
            else:
                trimmed = re.sub(r"[\s.!?。！？]+$", "", output)
                boundaries = list(re.finditer(r"[.!?。！？](?:\s|$)", trimmed))
                output = trimmed[: boundaries[-1].start() + 1] + " " if boundaries else ""
            cursor = match.end()
            while cursor < len(text) and text[cursor].isspace():
                cursor += 1
        text = output + text[cursor:]
    if settings.corrections_enabled and settings.corrections:
        text = correct_vocabulary(text, settings.corrections)
    if len(text) > 20000:
        raise UserError("Vocabulary corrections made the transcript too long. Use shorter replacements.")
    return text.strip(" ")


def format_transcript(result, settings):
    return {
        **result,
        **{
            key: format_text(result[key], settings)
            for key in ("text", "committed_text", "partial_text")
            if key in result
        },
    }
