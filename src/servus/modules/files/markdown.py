"""A small Markdown reader shared by the Word and PDF writers.

It understands what chat models write: headings, paragraphs, lists, tables, quotes, code,
bold, italic, inline code and links. Anything else stays readable as plain text.
"""

import re
from typing import NamedTuple


class Block(NamedTuple):
    kind: str  # heading, paragraph, bullet, number, table, code, quote, rule
    text: str = ""
    level: int = 0
    rows: tuple = ()


class Span(NamedTuple):
    text: str
    bold: bool = False
    italic: bool = False
    code: bool = False
    link: str = ""


INLINE = re.compile(
    r"(?P<code>`[^`\n]+`)"
    r"|(?P<link>\[[^\]\n]+\]\([^)\s]+\))"
    r"|(?P<bold>\*\*(?=\S).+?(?<=\S)\*\*|__(?=\S).+?(?<=\S)__)"
    r"|(?P<italic>(?<![\w*])\*(?=\S)[^*\n]+?(?<=\S)\*(?![\w*])|(?<!\w)_(?=\S)[^_\n]+?(?<=\S)_(?!\w))"
)


def spans(text, *, bold=False, italic=False):
    """Inline formatting as a flat list of styled pieces."""
    result, position = [], 0
    for match in INLINE.finditer(text):
        if match.start() > position:
            result.append(Span(text[position : match.start()], bold, italic))
        value = match.group()
        if match.lastgroup == "code":
            result.append(Span(value[1:-1], bold, italic, True))
        elif match.lastgroup == "link":
            label, address = value[1:-1].split("](", 1)
            result.append(
                Span(
                    label, bold, italic, False, address if address.startswith(("http://", "https://")) else ""
                )
            )
        elif match.lastgroup == "bold":
            result.extend(spans(value[2:-2], bold=True, italic=italic))
        else:
            result.extend(spans(value[1:-1], bold=bold, italic=True))
        position = match.end()
    if position < len(text):
        result.append(Span(text[position:], bold, italic))
    return result


def plain(text):
    return "".join(span.text for span in spans(text))


def table_cells(line):
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def blocks(text):
    lines = str(text).replace("\r\n", "\n").split("\n")
    result, paragraph, index = [], [], 0

    def flush():
        if paragraph:
            result.append(Block("paragraph", "\n".join(paragraph)))
            paragraph.clear()

    while index < len(lines):
        line = lines[index]
        stripped = line.strip()
        if stripped.startswith("```"):
            flush()
            end = next(
                (i for i in range(index + 1, len(lines)) if lines[i].strip().startswith("```")), len(lines)
            )
            result.append(Block("code", "\n".join(lines[index + 1 : end])))
            index = end + 1
            continue
        if (
            "|" in stripped
            and index + 1 < len(lines)
            and re.fullmatch(r"\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?", lines[index + 1].strip())
        ):
            flush()
            rows = [table_cells(line)]
            index += 2
            while index < len(lines) and "|" in lines[index]:
                rows.append(table_cells(lines[index]))
                index += 1
            result.append(Block("table", rows=tuple(tuple(row) for row in rows)))
            continue
        if "\t" in line.strip() and index + 1 < len(lines) and "\t" in lines[index + 1].strip():
            # Columns separated by tabs, as copied from a spreadsheet.
            flush()
            rows = []
            while index < len(lines) and "\t" in lines[index].strip():
                rows.append(tuple(cell.strip() for cell in lines[index].strip().split("\t")))
                index += 1
            result.append(Block("table", rows=tuple(rows)))
            continue
        heading = re.match(r"(#{1,6})\s+(.*)", stripped)
        bullet = re.match(r"(\s*)[-*•+]\s+(.*)", line)
        number = re.match(r"(\s*)\d+[.)]\s+(.*)", line)
        if not stripped:
            flush()
        elif heading:
            flush()
            result.append(Block("heading", heading[2].rstrip("# "), len(heading[1])))
        elif re.fullmatch(r"([-*_])\s*(\1\s*){2,}", stripped):
            flush()
            result.append(Block("rule"))
        elif bullet:
            flush()
            result.append(Block("bullet", bullet[2], min(len(bullet[1].expandtabs(4)) // 2, 3)))
        elif number:
            flush()
            result.append(Block("number", number[2], min(len(number[1].expandtabs(4)) // 2, 3)))
        elif stripped.startswith(">"):
            flush()
            result.append(Block("quote", stripped.lstrip("> ")))
        else:
            paragraph.append(stripped)
        index += 1
    flush()
    return result
