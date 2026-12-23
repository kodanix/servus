"""Word, PDF and PowerPoint files from the simple text a chat model writes."""

import io
import re
from functools import cache
from pathlib import Path
from xml.sax.saxutils import escape

from servus.core.config import UserError
from servus.modules.files.markdown import blocks, plain, spans

FONTS = Path(__file__).parent / "fonts"
ACCENT = "2F5FD0"
# Used only for a script the bundled font does not cover, such as Chinese or Hindi.
SYSTEM_FONTS = (
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/Nirmala.ttc",
    "C:/Windows/Fonts/arial.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf",
)


def word_document(title, text):
    from docx import Document
    from docx.enum.text import WD_BREAK
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    document = Document()
    document.core_properties.title = title
    document.core_properties.author = ""
    normal = document.styles["Normal"]
    normal.font.name, normal.font.size = "Calibri", Pt(11)
    normal.paragraph_format.space_after = Pt(8)
    normal.paragraph_format.line_spacing = 1.15
    for level in range(1, 5):
        style = document.styles[f"Heading {level}"]
        style.font.name = "Calibri"
        style.font.color.rgb = RGBColor.from_string("1B2A4A" if level == 1 else ACCENT)
        style.font.size = Pt({1: 22, 2: 16, 3: 13, 4: 11.5}[level])
        fonts = style.element.rPr.rFonts
        for name in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
            fonts.attrib.pop(qn(name), None)

    def write(paragraph, value):
        for span in spans(value):
            lines = span.text.split("\n")
            for index, line in enumerate(lines):
                run = paragraph.add_run(line)
                run.bold, run.italic = span.bold or None, span.italic or None
                if span.code:
                    run.font.name = "Consolas"
                if span.link and span.link != span.text:
                    run.text = f"{line} ({span.link})"
                if index < len(lines) - 1:
                    run.add_break(WD_BREAK.LINE)
        return paragraph

    for block in blocks(text):
        if block.kind == "heading":
            write(document.add_heading(level=min(block.level, 4)), block.text)
        elif block.kind in {"bullet", "number"}:
            base = "List Bullet" if block.kind == "bullet" else "List Number"
            suffix = f" {block.level + 1}" if 0 < block.level < 3 else ""
            write(document.add_paragraph(style=base + suffix), block.text)
        elif block.kind == "quote":
            write(document.add_paragraph(style="Intense Quote"), block.text)
        elif block.kind == "code":
            run = document.add_paragraph().add_run(block.text)
            run.font.name, run.font.size = "Consolas", Pt(9.5)
        elif block.kind == "table":
            width = max(map(len, block.rows))
            table = document.add_table(rows=0, cols=width, style="Light Grid Accent 1")
            for row in block.rows:
                cells = table.add_row().cells
                for cell, value in zip(cells, row, strict=False):
                    write(cell.paragraphs[0], value)
            document.add_paragraph()
        elif block.kind == "paragraph":
            write(document.add_paragraph(), block.text)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


@cache
def pdf_fonts():
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    pdfmetrics.registerFont(TTFont("Servus", str(FONTS / "DejaVuSans.ttf")))
    pdfmetrics.registerFont(TTFont("Servus-Bold", str(FONTS / "DejaVuSans-Bold.ttf")))
    pdfmetrics.registerFontFamily(
        "Servus", normal="Servus", bold="Servus-Bold", italic="Servus", boldItalic="Servus-Bold"
    )
    return pdfmetrics.getFont("Servus")


def pdf_font_for(text):
    """The bundled font, or an installed one when the text needs a script it lacks."""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFError, TTFont

    def covers(font):
        return all(ord(ch) in font.face.charToGlyph for ch in set(text) if not ch.isspace())

    bundled = pdf_fonts()
    missing = [ch for ch in set(text) if not ch.isspace() and ord(ch) not in bundled.face.charToGlyph]
    if not missing or all(ord(ch) > 0x1F000 or ord(ch) in range(0xFE00, 0xFE10) for ch in missing):
        return "Servus", set(missing)
    for path in SYSTEM_FONTS:
        if Path(path).is_file():
            try:
                font = TTFont("Servus-System", path)
            except TTFError:
                continue
            if covers(font):
                pdfmetrics.registerFont(font)
                return "Servus-System", set()
    raise UserError("A PDF cannot show every character of this text. Make a Word document (docx) instead.")


def pdf_document(title, text):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import (
        HRFlowable,
        ListFlowable,
        ListItem,
        Paragraph,
        Preformatted,
        SimpleDocTemplate,
        Spacer,
        Table,
        TableStyle,
    )

    font, unsupported = pdf_font_for(text + title)
    # Emoji have no glyph in document fonts. Leaving them out reads better than empty boxes.
    text = "".join(ch for ch in text if ch not in unsupported)
    accent, ink = colors.HexColor("#" + ACCENT), colors.HexColor("#1B2233")
    body = ParagraphStyle(
        "body", fontName=font, fontSize=10.5, leading=16, textColor=ink, spaceAfter=8, wordWrap=None
    )
    headings = {
        level: ParagraphStyle(
            f"h{level}",
            parent=body,
            fontName="Servus-Bold" if font == "Servus" else font,
            fontSize=size,
            leading=size * 1.3,
            spaceBefore=6 if level == 1 else 12,
            spaceAfter=6,
            textColor=ink if level == 1 else accent,
        )
        for level, size in ((1, 21), (2, 15), (3, 12.5), (4, 11))
    }
    code = ParagraphStyle(
        "code", parent=body, fontSize=9, leading=13, backColor=colors.HexColor("#F2F4F8"), borderPadding=8
    )
    quote = ParagraphStyle("quote", parent=body, leftIndent=14, textColor=colors.HexColor("#56617A"))

    def markup(value):
        result = []
        for span in spans(value):
            piece = escape(span.text).replace("\n", "<br/>")
            piece = f"<b>{piece}</b>" if span.bold else piece
            if span.link:
                piece = (
                    f'<link href="{escape(span.link, {chr(34): "&quot;"})}" color="#{ACCENT}">{piece}</link>'
                )
            result.append(piece)
        return "".join(result)

    story, pending = [], []

    def flush():
        if pending:
            kind = pending[0].kind
            story.append(
                ListFlowable(
                    [
                        ListItem(Paragraph(markup(b.text), body), leftIndent=18 + 14 * b.level)
                        for b in pending
                    ],
                    bulletType="bullet" if kind == "bullet" else "1",
                    bulletFontName=font,
                    bulletFontSize=9,
                    start="•" if kind == "bullet" else 1,
                    leftIndent=18,
                )
            )
            story.append(Spacer(1, 4))
            pending.clear()

    for block in blocks(text):
        if block.kind in {"bullet", "number"}:
            if pending and pending[0].kind != block.kind:
                flush()
            pending.append(block)
            continue
        flush()
        if block.kind == "heading":
            story.append(Paragraph(markup(block.text), headings[min(block.level, 4)]))
        elif block.kind == "paragraph":
            story.append(Paragraph(markup(block.text), body))
        elif block.kind == "quote":
            story.append(Paragraph(markup(block.text), quote))
        elif block.kind == "code":
            story.extend([Preformatted(block.text, code, maxLineLength=88), Spacer(1, 10)])
        elif block.kind == "rule":
            story.append(HRFlowable(width="100%", color=colors.HexColor("#D5DBE8"), spaceAfter=10))
        elif block.kind == "table":
            width = max(map(len, block.rows))
            small = ParagraphStyle("cell", parent=body, fontSize=9.5, leading=13, spaceAfter=0)
            head = ParagraphStyle("head", parent=small, textColor=colors.white)
            rows = [
                [Paragraph(markup(v), head if i == 0 else small) for v in (*row, *[""] * (width - len(row)))]
                for i, row in enumerate(block.rows)
            ]
            table = Table(rows, repeatRows=1, hAlign="LEFT")
            table.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), accent),
                        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F5F7FB")]),
                        ("LINEBELOW", (0, 0), (-1, -1), 0.5, colors.HexColor("#DCE2EE")),
                        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                        ("TOPPADDING", (0, 0), (-1, -1), 6),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ]
                )
            )
            story.extend([table, Spacer(1, 12)])
    flush()

    def footer(canvas, document):
        canvas.setFont(font, 8)
        canvas.setFillColor(colors.HexColor("#8A94A8"))
        canvas.drawRightString(A4[0] - 56, 30, str(document.page))

    buffer = io.BytesIO()
    SimpleDocTemplate(
        buffer,
        pagesize=A4,
        title=title,
        author="",
        leftMargin=56,
        rightMargin=56,
        topMargin=56,
        bottomMargin=56,
    ).build(story or [Spacer(1, 1)], onFirstPage=footer, onLaterPages=footer)
    return buffer.getvalue()


def presentation(title, slides):
    """A 16:9 deck: a title slide in the accent colour, then one idea per slide."""
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.enum.text import MSO_ANCHOR
    from pptx.util import Inches, Pt

    dark, accent, ink = (RGBColor.from_string(v) for v in ("16213B", ACCENT, "1B2233"))
    muted, white = RGBColor.from_string("A9B8DA"), RGBColor(255, 255, 255)
    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(13.333), Inches(7.5)
    deck.core_properties.title, deck.core_properties.author = title, ""
    title_only = deck.slide_layouts[5]

    def place(shape, left, top, width, height):
        shape.left, shape.top, shape.width, shape.height = map(Inches, (left, top, width, height))

    def fill(frame, value, size, color, bold=False):
        frame.word_wrap = True
        paragraph = frame.paragraphs[0]
        for span in spans(value):
            run = paragraph.add_run()
            run.text = span.text
            run.font.size, run.font.bold = Pt(size), bold or span.bold
            run.font.color.rgb, run.font.name = color, "Calibri"
        return paragraph

    def new_slide(heading, background=None):
        slide = deck.slides.add_slide(title_only)
        if background is not None:
            slide.background.fill.solid()
            slide.background.fill.fore_color.rgb = background
        return slide, slide.shapes.title

    slide, heading = new_slide(title, dark)
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, *map(Inches, (1, 2.55, 0.9, 0.09)))
    bar.fill.solid()
    bar.fill.fore_color.rgb = RGBColor.from_string("FF9F5A")
    bar.line.fill.background()
    place(heading, 0.9, 2.8, 11.4, 2)
    heading.text_frame.vertical_anchor = MSO_ANCHOR.TOP
    fill(heading.text_frame, title, 46, white, True).alignment = 1
    for number, item in enumerate(slides, 1):
        name, points = item["title"], [p for p in item["points"] if str(p).strip()]
        slide, heading = new_slide(name)
        band = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(0.28), deck.slide_height)
        band.fill.solid()
        band.fill.fore_color.rgb = accent
        band.line.fill.background()
        place(heading, 0.9, 0.55, 11.5, 1.1)
        heading.text_frame.vertical_anchor = MSO_ANCHOR.MIDDLE
        fill(heading.text_frame, name, 34, dark, True).alignment = 1
        box = slide.shapes.add_textbox(*map(Inches, (0.9, 1.95, 11.5, 4.7))).text_frame
        box.word_wrap = True
        total = sum(len(str(p)) for p in points)
        size = 26 if total < 260 and len(points) <= 5 else 21 if total < 620 and len(points) <= 8 else 16
        for index, point in enumerate(points[:14]):
            paragraph = box.paragraphs[0] if index == 0 else box.add_paragraph()
            paragraph.space_after = Pt(size * 0.55)
            for piece, color, bold in (
                ("•  ", accent, True),
                *((s.text, ink, s.bold) for s in spans(re.sub(r"^\s*[-•*]\s+", "", str(point)))),
            ):
                run = paragraph.add_run()
                run.text = piece
                run.font.size, run.font.bold, run.font.name = Pt(size), bold, "Calibri"
                run.font.color.rgb = color
        page = slide.shapes.add_textbox(*map(Inches, (12.2, 6.85, 0.8, 0.4))).text_frame
        fill(page, str(number), 12, muted)
        if item.get("notes"):
            slide.notes_slide.notes_text_frame.text = str(item["notes"])
    buffer = io.BytesIO()
    deck.save(buffer)
    return buffer.getvalue()


def presentation_text(data):
    from pptx import Presentation

    parts = []
    for number, slide in enumerate(Presentation(io.BytesIO(data)).slides, 1):
        lines = [
            "".join(run.text for run in paragraph.runs)
            for shape in slide.shapes
            if shape.has_text_frame
            for paragraph in shape.text_frame.paragraphs
        ]
        lines = [line for line in lines if line.strip()]
        if lines:
            parts.append(f"## Slide {number}: {lines[0]}\n" + "\n".join(lines[1:]))
    return "\n\n".join(parts)


def file_title(text, fallback):
    """The first heading, or a readable form of the file name."""
    heading = next((plain(b.text) for b in blocks(text) if b.kind == "heading"), "")
    return heading or re.sub(r"[_-]+", " ", Path(fallback).stem).strip().capitalize()
