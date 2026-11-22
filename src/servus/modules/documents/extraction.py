"""Data-only document extraction. Called in a supervised, disposable child process."""

import csv
import io
import json
import re
import zipfile
from pathlib import PurePosixPath

from servus.core.config import UserError

MAX_BYTES = 20 * 1024**2
MAX_CHARACTERS = 1_000_000
MAX_PAGES = 300
MAX_ROWS = 20_000
MAX_COLUMNS = 80
SUPPORTED = {
    ".pdf",
    ".docx",
    ".xlsx",
    ".csv",
    ".tsv",
    ".txt",
    ".md",
    ".log",
    ".json",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
}


def safe_zip(data):
    archive = None
    try:
        if data.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
            raise UserError(
                "Encrypted or legacy Office documents are not supported. Export an unencrypted DOCX or XLSX copy."
            )
        archive = zipfile.ZipFile(io.BytesIO(data))
        items = archive.infolist()
        if len(items) > 2000 or sum(item.file_size for item in items) > 64 * 1024**2:
            raise UserError("This document expands beyond the 64 MiB archive limit.")
        for item in items:
            path = PurePosixPath(item.filename)
            if (
                path.is_absolute()
                or ".." in path.parts
                or "\\" in item.filename
                or ":" in item.filename
                or item.flag_bits & 1
            ):
                raise UserError("This document contains unsafe or encrypted archive entries.")
            if item.file_size > 32 * 1024**2 or item.file_size > max(1, item.compress_size) * 500:
                raise UserError("This document has an unusually large compressed entry.")
            if item.filename.lower().endswith("vbaproject.bin"):
                raise UserError("Macro-enabled documents are not supported. Export a copy without macros.")
            if item.filename.lower().endswith((".xml", ".rels")):
                xml = archive.read(item)
                declarations = xml.replace(b"\x00", b"").upper()
                if b"<!DOCTYPE" in declarations or b"<!ENTITY" in declarations:
                    raise UserError(
                        "Document type declarations and entities are not supported in Office files."
                    )
        return archive
    except (zipfile.BadZipFile, OSError):
        if archive:
            archive.close()
        raise UserError("This Office document is not a valid ZIP-based file.") from None
    except BaseException:
        if archive:
            archive.close()
        raise


def decode_text(data):
    try:
        return data.decode("utf-16" if data.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig")
    except UnicodeError:
        raise UserError("Save this text file as UTF-8 or UTF-16, then import it again.") from None


def clean_text(text):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(text)).strip()


def extract_docx(data):
    from lxml import etree

    with safe_zip(data) as archive:
        try:
            xml = archive.read("word/document.xml")
        except KeyError:
            raise UserError("This DOCX has no document body.") from None
    if b"<!DOCTYPE" in xml.upper() or b"<!ENTITY" in xml.upper():
        raise UserError("Document type declarations and entities are not supported in Office files.")
    try:
        root = etree.fromstring(
            xml, parser=etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False)
        )
    except etree.XMLSyntaxError:
        raise UserError("The DOCX document body could not be read.") from None
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    paragraphs = root.xpath("//w:body//w:p", namespaces=ns)
    units = []
    for start in range(0, len(paragraphs), 30):
        text = "\n".join(
            "".join(p.xpath(".//w:t/text()", namespaces=ns)) for p in paragraphs[start : start + 30]
        )
        if text.strip():
            units.append(
                {
                    "locator": f"Paragraphs {start + 1}–{min(start + 30, len(paragraphs))}",
                    "text": clean_text(text),
                }
            )
    return units, [], ["Layout, headers, comments and tracked-change history are not reproduced."]


def table_units(name, rows):
    if len(rows) > MAX_ROWS or any(len(row) > MAX_COLUMNS for row in rows):
        raise UserError("Use a table with at most 20,000 rows and 80 columns.")
    converted = [[clean_text(value) if value is not None else "" for value in row] for row in rows]
    if sum(len(value) for row in converted for value in row) > MAX_CHARACTERS:
        raise UserError("The table exceeds one million extracted characters.")
    units = []
    for start in range(0, len(converted), 40):
        section = converted[start : start + 40]
        output = io.StringIO()
        csv.writer(output).writerows(section)
        units.append(
            {
                "locator": f"{name} · rows {start + 1}–{min(start + 40, len(rows))}",
                "text": output.getvalue().strip(),
            }
        )
    return units, {
        "name": name,
        "row_count": len(rows),
        "column_count": max(map(len, converted), default=0),
        "rows": converted[:200],
        "preview_truncated": len(rows) > 200,
    }


def extract_table(data, suffix):
    if suffix in {".csv", ".tsv"}:
        text = decode_text(data)
        if suffix == ".tsv":
            dialect = csv.excel_tab
        else:
            try:
                dialect = csv.Sniffer().sniff(text[:8192], delimiters=",;\t|")
            except csv.Error:
                dialect = csv.excel
        rows = []
        try:
            for row in csv.reader(io.StringIO(text), dialect):
                rows.append(row)
                if len(rows) > MAX_ROWS:
                    raise UserError("Use a table with at most 20,000 rows.")
        except csv.Error:
            raise UserError("This table could not be parsed. Export it as UTF-8 CSV and try again.") from None
        units, table = table_units("Table", rows)
        return units, [table], []
    with safe_zip(data):
        pass
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=False, keep_links=False)
    try:
        if len(workbook.worksheets) > 30:
            raise UserError("Import a workbook with at most 30 sheets.")
        units, tables = [], []
        for sheet in workbook.worksheets:
            if (sheet.max_row or 0) > MAX_ROWS or (sheet.max_column or 0) > MAX_COLUMNS:
                raise UserError("Use sheets with at most 20,000 rows and 80 columns.")
            rows = []
            for row in sheet.iter_rows(values_only=True):
                rows.append(row)
                if len(rows) > MAX_ROWS:
                    raise UserError("This sheet exceeds the row limit.")
            sections, table = table_units(sheet.title, rows)
            units.extend(sections)
            tables.append(table)
        return (
            units,
            tables,
            [
                "Formulas are shown as source text and are never executed. Table previews show the first 200 rows per sheet."
            ],
        )
    finally:
        workbook.close()


def extract_pdf(data, ocr):
    from pypdf import PdfReader

    reader = PdfReader(
        io.BytesIO(data), strict=True, root_object_recovery_limit=1000, xref_stream_maximum_entries=500_000
    )
    if reader.is_encrypted:
        raise UserError("This PDF is encrypted. Export an unencrypted copy before importing.")
    if len(reader.pages) > MAX_PAGES:
        raise UserError("Split this PDF into files of at most 300 pages.")
    units, warnings = [], []
    total = 0
    for index, page in enumerate(reader.pages):
        contents = page.get_contents()
        if contents and len(contents.get_data()) > 16 * 1024**2:
            raise UserError("A PDF page exceeds the 16 MiB decoded content limit.")
        text = clean_text(page.extract_text() or "")
        method = "text"
        if not text:
            images = []
            for number, item in enumerate(page.images):
                if number >= 6:
                    warnings.append(f"Page {index + 1}: only the first six embedded images were read.")
                    break
                if len(item.data) <= 10 * 1024**2:
                    images.append(ocr(item.data))
            text = clean_text("\n".join(images))
            method = "ocr"
        if text:
            units.append({"locator": f"Page {index + 1}", "page": index + 1, "text": text, "method": method})
        else:
            warnings.append(
                f"Page {index + 1} has no readable text. Full-page rasterization is not available."
            )
        total += len(text)
        if total > MAX_CHARACTERS:
            raise UserError("This document exceeds one million extracted characters.")
    if any(item.get("method") == "ocr" for item in units):
        warnings.append("Scanned image OCR can misread numbers and reading order. Check the original source.")
    return units, [], warnings


def extract(data, suffix, ocr=None):
    if len(data) > MAX_BYTES:
        raise UserError("Choose a document smaller than 20 MiB.")
    suffix = suffix.lower()
    if suffix not in SUPPORTED:
        raise UserError("Import PDF, DOCX, XLSX, CSV, text, Markdown, JSON, logs or a PNG/JPEG/WebP image.")
    if ocr is None:
        from servus.infrastructure.web.documents import ImageText, normalize_image

        reader = ImageText()

        def ocr(content):
            return reader.read(normalize_image(content)[0])

    try:
        if suffix == ".pdf":
            units, tables, warnings = extract_pdf(data, ocr)
        elif suffix == ".docx":
            units, tables, warnings = extract_docx(data)
        elif suffix in {".xlsx", ".csv", ".tsv"}:
            units, tables, warnings = extract_table(data, suffix)
        elif suffix in {".png", ".jpg", ".jpeg", ".webp"}:
            units, tables, warnings = (
                [{"locator": "Image text", "text": ocr(data), "method": "ocr"}],
                [],
                ["OCR can misread names and numbers. Check the source image."],
            )
        else:
            text = decode_text(data)
            if suffix == ".json":
                text = json.dumps(json.loads(text), ensure_ascii=False, indent=2)
            lines = text.splitlines()
            units = [
                {
                    "locator": f"Lines {start + 1}–{min(start + 60, len(lines))}",
                    "text": "\n".join(lines[start : start + 60]),
                }
                for start in range(0, len(lines), 60)
            ]
            tables, warnings = [], []
        units = [{**unit, "text": clean_text(unit["text"])} for unit in units if clean_text(unit["text"])]
        if not units:
            raise UserError("No readable text was found. Try a clearer scan or a text-based export.")
        if sum(len(unit["text"]) for unit in units) > MAX_CHARACTERS:
            raise UserError("This document exceeds one million extracted characters.")
        return {"units": units, "tables": tables, "warnings": warnings[:30]}
    except UserError:
        raise
    except Exception as exc:
        raise UserError(
            "This document could not be read. Check that the extension matches the file, or export a fresh copy."
        ) from exc


def chunks(extracted, identity, digest):
    result = []
    for unit in extracted["units"]:
        text = unit["text"]
        for start in range(0, len(text), 1300):
            number = len(result) + 1
            result.append(
                {
                    "citation": f"[D:{identity}:{digest[:10]}:{number}]",
                    "document_id": identity,
                    "index": number,
                    "locator": unit["locator"],
                    "page": unit.get("page"),
                    "text": text[start : start + 1500],
                }
            )
    return result
