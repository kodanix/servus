"""Portable text exports. No source markup or spreadsheet formula is executed."""

import csv
import io
import re
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from servus.core.config import UserError
from servus.modules.documents.extraction import MAX_CHARACTERS, clean_text

FORMATS = {
    "txt": "text/plain; charset=utf-8",
    "md": "text/markdown; charset=utf-8",
    "csv": "text/csv; charset=utf-8",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "pdf": "application/pdf",
}


def _csv(text):
    source = io.StringIO(text, newline="")
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    try:
        for row in csv.reader(source):
            # Leading whitespace does not make formulas safe in spreadsheet apps.
            writer.writerow(
                ["'" + cell if re.match(r'^[\s\ufeff]*[=+\-@]', cell) else cell for cell in row]
            )
    except csv.Error:
        raise UserError("This text could not be exported as CSV. Use TXT or Markdown instead.") from None
    return output.getvalue().encode("utf-8-sig")


def _docx(text):
    buffer = io.BytesIO()
    paragraphs = "".join(
        '<w:p><w:r><w:t xml:space="preserve">' + escape(line) + "</w:t></w:r></w:p>"
        for line in text.splitlines()
    )
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        )
        archive.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        )
        archive.writestr(
            "word/document.xml",
            '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
            + paragraphs
            + "<w:sectPr/></w:body></w:document>",
        )
    return buffer.getvalue()


def _pdf(title, text):
    import reportlab
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

    # ReportLab distributes this open font with its runtime on Windows and Linux.
    font = TTFont("ServusVera", str(Path(reportlab.__file__).parent / "fonts" / "Vera.ttf"))
    missing = {
        character
        for character in title + text
        if not character.isspace() and ord(character) not in font.face.charToGlyph
    }
    if missing:
        raise UserError(
            "PDF export cannot display every character in this document with its bundled font. Export DOCX, TXT or Markdown to preserve all languages."
        )
    if len(text) > 200_000:
        raise UserError(
            "PDF export supports up to 200,000 characters. Export TXT or DOCX for this larger document."
        )
    pdfmetrics.registerFont(font)
    buffer = io.BytesIO()
    style = ParagraphStyle("ServusDocument", fontName="ServusVera", fontSize=10, leading=15, wordWrap="CJK")
    heading = ParagraphStyle("ServusTitle", parent=style, fontSize=16, leading=22, spaceAfter=18)
    content = [Paragraph(escape(title), heading)]
    for paragraph in text.splitlines():
        content.append(Paragraph(escape(paragraph), style) if paragraph else Spacer(1, 10))
    SimpleDocTemplate(
        buffer, title=title, author="Servus", leftMargin=48, rightMargin=48, topMargin=48, bottomMargin=48
    ).build(content)
    return buffer.getvalue()


def export_text(title: str, text: str, format: str):
    """Return bytes, media type and safe download filename for a generated report."""
    if format not in FORMATS:
        raise UserError("Choose TXT, Markdown, CSV, DOCX or PDF.")
    if not isinstance(text, str) or len(text) > MAX_CHARACTERS:
        raise UserError("Exports support up to one million characters.")
    title = clean_text(str(title))[:160] or "Document"
    text = clean_text(text)
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", title).strip(" .")[:140] or "Document"
    body = (
        _csv(text)
        if format == "csv"
        else _docx(text)
        if format == "docx"
        else _pdf(title, text)
        if format == "pdf"
        else text.encode("utf-8")
    )
    return body, FORMATS[format], name + "." + format
