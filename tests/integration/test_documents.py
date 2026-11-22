import io
import json
import time
import zipfile
from pathlib import Path

import pytest

from servus.core.config import UserError
from servus.modules.documents.exports import export_text
from servus.modules.documents.extraction import extract, safe_zip
from servus.modules.documents.service import Documents


@pytest.fixture
def documents(app):
    return Documents(app.state.store, app.state.jobs)


def complete(app, result):
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        job = app.state.jobs.outcome(result["job"]["id"])
        if job["status"] not in {"queued", "running"}:
            assert job["status"] == "completed", job
            return
        time.sleep(0.05)
    pytest.fail("Document indexing did not finish")


def project(client, name="Knowledge"):
    return client.post("/api/projects", json={"name": name, "template_id": "custom"}).json()


def test_project_documents_have_bounded_cited_search_and_no_cross_project_leak(client, app, documents):
    one, two = project(client), project(client, "Other project")
    text = "Árvíztűrő supplier Acme. Delivery takes 14 days. Price is 400 EUR.\n" * 55
    imported = documents.import_bytes(one["id"], "quotation.txt", text.encode())
    complete(app, imported)
    assert documents.list(one["id"])[0]["status"] == "ready"
    found = documents.retrieve(one["id"], "delivery price", max_chars=1800)
    assert found["excerpts"] and len(found["context"]) <= 1800
    assert all(item["citation"].startswith("[D:") for item in found["excerpts"])
    assert documents.retrieve(two["id"], "delivery")["excerpts"] == []
    with pytest.raises(UserError):
        documents.retrieve(two["id"], "delivery", [imported["document"]["id"]])
    with pytest.raises(UserError):
        documents.import_bytes(one["id"], "../escape.txt", b"escape")
    assert not list(app.state.store.settings.projects_dir.glob("escape.txt"))


def test_docx_extracts_paragraphs_and_tables_without_following_external_relations():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Magyar árvíztűrő</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Price</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>400</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>',
        )
        archive.writestr(
            "word/_rels/document.xml.rels",
            '<Relationships><Relationship Target="https://invalid.example/never-fetch" TargetMode="External"/></Relationships>',
        )
    result = extract(buffer.getvalue(), ".docx")
    assert "árvíztűrő" in str(result)
    assert "400" in str(result)


def test_zip_paths_entities_and_bombs_are_rejected():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("../escape.xml", "bad")
    with pytest.raises(UserError):
        safe_zip(buffer.getvalue())
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(
            "word/document.xml", '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///C:/Windows/win.ini">]><x>&e;</x>'
        )
    with pytest.raises(UserError):
        extract(buffer.getvalue(), ".docx")


def test_exports_preserve_unicode_and_neutralize_spreadsheet_formulas():
    body, media, name = export_text("Review", 'name,amount\n=HYPERLINK("evil"),-42\nÁrvíztűrő,3', "csv")
    assert b"'=HYPERLINK" in body and b"'-42" in body
    body, media, name = export_text("Review", "Árvíztűrő 中文 العربية", "docx")
    assert "中文" in str(extract(body, ".docx"))
    assert name.endswith(".docx")


def test_reindex_replaces_search_and_restore_rebuilds_derived_index(client, app, documents):
    owner = project(client)
    imported = documents.import_bytes(owner["id"], "notes.txt", b"First version contains cantaloupe.")
    complete(app, imported)
    identity = imported["document"]["id"]
    record, path = documents.source(identity)
    path.write_text("Second version contains papaya.", encoding="utf-8")
    with pytest.raises(UserError, match="changed"):
        documents.source(identity)
    result = documents.reindex(identity)
    complete(app, result)
    assert not documents.retrieve(owner["id"], "cantaloupe")["excerpts"]
    assert documents.retrieve(owner["id"], "papaya")["excerpts"]
    documents.index.clear()
    restored = Documents(app.state.store, app.state.jobs)
    assert restored.retrieve(owner["id"], "papaya")["excerpts"]
    assert restored.read(identity)["chunks"]


def test_json_is_data_and_unsupported_files_fail_without_execution():
    assert "hello" in str(extract(json.dumps({"text": "hello"}).encode(), ".json"))
    with pytest.raises(UserError):
        extract(b'print("never run")', ".exe")


def test_pdf_text_pages_encryption_and_missing_font_are_explicit():
    from pypdf import PdfReader, PdfWriter

    body, _, _ = export_text("Invoice", "Supplier Acme\nTotal 400 EUR\nDelivery 14 days", "pdf")
    result = extract(body, ".pdf")
    assert result["units"][0]["locator"] == "Page 1"
    assert "400 EUR" in result["units"][0]["text"]
    writer = PdfWriter()
    writer.append(PdfReader(io.BytesIO(body)))
    writer.encrypt("fixture-password")
    encrypted = io.BytesIO()
    writer.write(encrypted)
    with pytest.raises(UserError, match="encrypted"):
        extract(encrypted.getvalue(), ".pdf")
    with pytest.raises(UserError, match="preserve all languages"):
        export_text("Report", "中文 العربية", "pdf")


def test_xlsx_cells_are_values_and_formulas_never_executed():
    from openpyxl import Workbook

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Quotes"
    sheet.append(["Supplier", "Total", "Formula"])
    sheet.append(["Árvíztűrő", 400, '=WEBSERVICE("https://invalid.example/never-fetch")'])
    output = io.BytesIO()
    workbook.save(output)
    result = extract(output.getvalue(), ".xlsx")
    assert result["tables"][0]["rows"][1][1] == "400"
    assert result["tables"][0]["rows"][1][2].startswith("=WEBSERVICE")
    assert "never executed" in str(result["warnings"])


def test_office_macros_and_encoded_entities_are_rejected():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("xl/vbaProject.bin", b"not executed")
    with pytest.raises(UserError, match="Macro"):
        safe_zip(buffer.getvalue())
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(
            "xl/workbook.xml", '<!DOCTYPE x [<!ENTITY e SYSTEM "https://invalid.example">]><x>&e;</x>'
        )
    with pytest.raises(UserError, match="entities"):
        extract(buffer.getvalue(), ".xlsx")


def test_scanned_image_and_pdf_extraction_returns_ocr_notes():
    from PIL import Image
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen.canvas import Canvas

    source = io.BytesIO()
    Image.new("RGB", (120, 80), "white").save(source, format="PNG")
    image = extract(source.getvalue(), ".png", ocr=lambda data: "Receipt total 400 EUR")
    assert "400" in image["units"][0]["text"]
    output = io.BytesIO()
    canvas = Canvas(output)
    canvas.drawImage(ImageReader(io.BytesIO(source.getvalue())), 10, 10, width=120, height=80)
    canvas.save()
    result = extract(output.getvalue(), ".pdf", ocr=lambda data: "Receipt total 400 EUR")
    assert result["units"][0]["method"] == "ocr"
    assert "Check the original" in str(result["warnings"])


def test_document_http_upload_export_and_hostile_search_are_scoped(client, app, documents):
    from servus.modules.documents.routes import document_router

    app.include_router(document_router(documents))
    owner = project(client)
    result = client.post(
        f"/api/projects/{owner['id']}/documents",
        params={"filename": "test.txt"},
        content=b"Papaya price 400 EUR",
        headers={"Content-Type": "application/octet-stream"},
    )
    assert result.status_code == 202, result.text
    complete(app, result.json())
    identity = result.json()["document"]["id"]
    assert client.get(f"/api/projects/{owner['id']}/documents").json()[0]["id"] == identity
    for query in ["Papaya", '" OR * NOT ()', '"; DROP TABLE records; --', "Papaya NEAR(price)", "\x00"]:
        response = client.get("/api/documents/search", params={"project_id": owner["id"], "q": query})
        assert response.status_code == 200, response.text
        assert all(item["document_id"] == identity for item in response.json()["excerpts"])
    exported = client.get(f"/api/documents/{identity}/export?format=csv")
    assert exported.status_code == 200
    assert "citation,source,location,text" in exported.text
    original = client.get(f"/api/documents/{identity}/source")
    assert original.content == b"Papaya price 400 EUR"
    assert "attachment" in original.headers["Content-Disposition"]
    assert original.headers["X-Content-Type-Options"] == "nosniff"


def test_selected_comparison_covers_each_source_and_changed_sources_cannot_be_retrieved(
    client, app, documents
):
    owner = project(client)
    one = documents.import_bytes(owner["id"], "one.txt", b"Alpha quote price 400 EUR\n" * 80)
    two = documents.import_bytes(owner["id"], "two.txt", b"Beta quote shipping 20 days\n" * 80)
    complete(app, one)
    complete(app, two)
    identities = [one["document"]["id"], two["document"]["id"]]
    result = documents.retrieve(owner["id"], "price", identities, max_chars=3000)
    assert {item["document_id"] for item in result["excerpts"]} == set(identities)
    assert len(result["context"]) <= 3000
    path = Path(one["document"]["path"])
    path.write_text("Source changed", encoding="utf-8")
    with pytest.raises(UserError, match="changed"):
        documents.retrieve(owner["id"], "price", identities)


def test_linked_document_source_is_rejected(client, app, documents, tmp_path):
    owner = project(client)
    item = documents.import_bytes(owner["id"], "notes.txt", b"Notes")
    complete(app, item)
    source = Path(item["document"]["path"])
    outside = tmp_path / "outside.txt"
    outside.write_text("Private fixture outside project", encoding="utf-8")
    source.unlink()
    try:
        source.symlink_to(outside)
    except OSError:
        pytest.skip("Creating links requires Windows developer privileges")
    with pytest.raises(UserError, match="linked"):
        documents.source(item["document"]["id"])
    assert outside.read_text(encoding="utf-8") == "Private fixture outside project"


def test_old_citation_never_silently_opens_new_source(client, app, documents):
    owner = project(client)
    item = documents.import_bytes(owner["id"], "notes.txt", b"Price 400 EUR")
    complete(app, item)
    identity = item["document"]["id"]
    previous = documents.read(identity)
    assert previous["sha256"] in previous["source_url"]
    Path(item["document"]["path"]).write_bytes(b"Price 500 EUR")
    complete(app, documents.reindex(identity))
    with pytest.raises(UserError, match="since it was cited"):
        documents.source(identity, previous["sha256"])


def test_reader_cancellation_cleans_up_its_child():
    import multiprocessing

    from servus.core.config import Cancelled
    from servus.modules.documents.worker import extract_bounded

    class CancelledContext:
        def check(self):
            raise Cancelled()

    before = {child.pid for child in multiprocessing.active_children()}
    with pytest.raises(Cancelled):
        extract_bounded(b"Never used", ".txt", CancelledContext())
    assert {child.pid for child in multiprocessing.active_children()} == before
