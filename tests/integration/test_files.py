"""Spreadsheets, documents, presentations and the files people attach."""

import io

import pytest
from openpyxl import load_workbook

from servus.core.config import UserError
from servus.modules.files import spreadsheets, writers
from servus.modules.files.calculator import calculate
from servus.modules.files.markdown import blocks
from servus.modules.files.service import clean_name

ACTOR = {"source": "mcp", "principal_id": "test"}


def cells(data):
    return [list(row) for row in load_workbook(io.BytesIO(data)).active.iter_rows(values_only=True)]


def test_a_table_gets_real_numbers_a_formula_total_and_a_chart():
    data = spreadsheets.create_workbook(
        "Budget",
        ["What", "Cost"],
        [["What", "Cost"], ["Rent", "1,500"], {"what": "Food", "cost": 300.5}, ["Total", 9999]],
        chart="pie",
    )
    # The repeated header and the model's own wrong total are replaced by a formula.
    assert cells(data) == [["What", "Cost"], ["Rent", 1500], ["Food", 300.5], ["Total", "=SUM(B2:B3)"]]
    sheet = load_workbook(io.BytesIO(data)).active
    assert len(sheet._charts) == 1 and sheet.freeze_panes == "A2"
    flat = spreadsheets.create_workbook("Flat", ["A", "B"], ["x", 1, "y", 2])
    assert cells(flat)[1:] == [["x", 1], ["y", 2]]
    for rows in ([], ["one", "two", "three"]):
        with pytest.raises(UserError):
            spreadsheets.create_workbook("Bad", ["A", "B"], rows)


def test_changing_a_table_keeps_the_total_and_the_chart_complete():
    data = spreadsheets.create_workbook(
        "B", ["What", "Cost"], [["Rent", 500], ["Food", 300]], total=True, chart="bar"
    )
    changed = spreadsheets.edit_workbook(
        data, cells={"B2": 550, "food": 350, "Phone": 20}, rows=[["Gym", 30]]
    )
    assert cells(changed)[1:] == [
        ["Rent", 550],
        ["Food", 350],
        ["Gym", 30],
        ["Phone", 20],
        ["Total", "=SUM(B2:B5)"],
    ]
    series = load_workbook(io.BytesIO(changed)).active._charts[0].series[0]
    assert series.val.numRef.f.endswith("$B$2:$B$5")
    with pytest.raises(UserError, match="not a cell"):
        spreadsheets.edit_workbook(data, cells={"1": 5})


def test_formulas_that_reach_outside_the_file_are_only_text():
    data = spreadsheets.create_workbook(
        "X", ["A"], [['=WEBSERVICE("http://x")'], ["=cmd|' /C calc'!A0"], ["=[other.xlsx]A!B1"], ["=1+1"]]
    )
    sheet = load_workbook(io.BytesIO(data)).active
    assert [sheet.cell(row, 1).data_type for row in range(2, 6)] == ["s", "s", "s", "f"]


def test_previews_show_results_and_columns_are_added_up():
    rows = [
        ["What", "Cost", "Double"],
        ["Rent", "500", "=B2*2"],
        ["Food", "300", "=B3*2"],
        ["Total", "=SUM(B2:B3)", "=SUM(C2:C3)"],
    ]
    assert spreadsheets.computed(rows)[1:] == [
        ["Rent", "500", "1000"],
        ["Food", "300", "600"],
        ["Total", "800", "1600"],
    ]
    assert spreadsheets.computed([["=A1"], ["=NOPE(A1)"]]) == [["=A1"], ["=NOPE(A1)"]]
    summary = spreadsheets.column_summary([["What", "Cost"], ["a", "1"], ["b", "3"]])
    assert summary == [{"column": "Cost", "count": 2, "sum": 4, "average": 2.0, "min": 1, "max": 3}]


@pytest.mark.parametrize(
    ("text", "answer"),
    [
        ("17.5% of 2340", 409.5),
        ("200 + 15%", 230),
        ("1,250,000 / 4", 312500),
        ("2^10", 1024),
        ("mean([3, 4, 8])", 5),
        ("12 x 4", 48),
        ('days("2026-01-01", "2026-12-24")', 357),
    ],
)
def test_calculations_are_exact(text, answer):
    assert calculate(text) == answer


@pytest.mark.parametrize("text", ['__import__("os")', "9**9**9", "a + 1", "(1).real", "1/0", "x" * 5000])
def test_the_calculator_runs_no_code(text):
    with pytest.raises(UserError):
        calculate(text)


TEXT = "# Őszi terv\n\nEgy **fontos** szó.\n\n- alma\n- körte\n\n| Város | Lakó |\n|---|---|\n| Győr | 130000 |\n\nПривет 😀"


def test_documents_keep_accents_tables_and_structure():
    from docx import Document
    from pypdf import PdfReader

    word = Document(io.BytesIO(writers.word_document("Terv", TEXT)))
    assert [p.text for p in word.paragraphs][:4] == ["Őszi terv", "Egy fontos szó.", "alma", "körte"]
    assert word.tables[0].cell(1, 0).text == "Győr"
    page = PdfReader(io.BytesIO(writers.pdf_document("Terv", TEXT))).pages[0].extract_text()
    assert "Őszi terv" in page and "Győr" in page and "Привет" in page
    assert [block.kind for block in blocks("A\tB\n1\t2\n\n1. one\n> said\n```\nx\n```")] == [
        "table",
        "number",
        "quote",
        "code",
    ]


def test_presentations_open_with_a_title_and_can_be_read_back():
    deck = writers.presentation(
        "Volcanoes", [{"title": "What", "points": ["**Hot** rock"], "notes": "Smile"}]
    )
    text = writers.presentation_text(deck)
    assert "Volcanoes" in text and "Hot rock" in text


def test_names_are_safe_on_every_system():
    assert clean_name("a/b:c?.pdf", "docx") == "a-b-c-.docx"
    assert clean_name("../../etc/passwd", "txt") == "-..-etc-passwd.txt"
    assert clean_name("con", "xlsx") == "con file.xlsx"
    assert clean_name("report v1.2", "docx") == "report v1.2.docx"


def test_files_are_kept_found_changed_and_deleted_only_by_the_person(client, app, monkeypatch):
    tools = app.state.app_tools
    made = tools.invoke(
        "create_spreadsheet", {"name": "Budget", "columns": ["What", "Cost"], "rows": [["Rent", 500]]}, ACTOR
    )["file"]
    again = tools.invoke(
        "create_spreadsheet", {"name": "Budget", "columns": ["What", "Cost"], "rows": [["Rent", 1]]}, ACTOR
    )["file"]
    assert (made["name"], again["name"]) == ("Budget.xlsx", "Budget (2).xlsx")
    assert tools.invoke("read_file", {"name": "budget"}, ACTOR)["sheets"][0]["rows"][1] in (
        ["Rent", "500"],
        ["Rent", "1"],
    )
    with pytest.raises(UserError, match="no file called"):
        tools.invoke("read_file", {"name": "holiday.docx"}, ACTOR)
    path = app.state.store.settings.files_dir / "Budget.xlsx"
    assert path.is_file()

    sent = client.post(
        "/api/files", content="name;age\nÉva;30\n".encode(), headers={"X-File-Name": "people%20list.csv"}
    )
    assert sent.status_code == 201 and sent.json()["name"] == "people list.csv"
    preview = client.get(f"/api/files/{sent.json()['id']}/preview").json()
    assert preview["tables"][0]["rows"] == [["name", "age"], ["Éva", "30"]]
    bad = client.post("/api/files", content=b"not a workbook", headers={"X-File-Name": "broken.xlsx"})
    assert bad.status_code == 400
    assert client.post("/api/files", content=b"MZ", headers={"X-File-Name": "tool.exe"}).status_code == 400
    assert {row["name"] for row in client.get("/api/files").json()} == {
        "Budget.xlsx",
        "Budget (2).xlsx",
        "people list.csv",
    }

    opened = []
    monkeypatch.setattr("servus.modules.files.service.open_file", opened.append)
    monkeypatch.setattr("servus.modules.files.service.reveal_file", lambda p: opened.append(("shown", p)))
    client.post(f"/api/files/{made['id']}/open")
    script = client.post("/api/files", content=b"print(1)", headers={"X-File-Name": "run.py"}).json()
    client.post(f"/api/files/{script['id']}/open")
    # A script is shown in its folder. Servus never starts it.
    assert opened == [path, ("shown", app.state.store.settings.files_dir / "run.py")]

    assert client.patch(f"/api/files/{made['id']}", json={"name": "Home"}).json()["name"] == "Home.xlsx"
    assert not path.exists()
    assert not [name for name in tools.tools if "delete" in name and "file" in name]
    assert client.delete(f"/api/files/{made['id']}").status_code == 200
    assert not (app.state.store.settings.files_dir / "Home.xlsx").exists()


def test_attached_files_reach_the_model_and_survive_a_retry(client, app):
    from tests.integration.test_assistant import Decisions, create_chat, finish

    chat = create_chat(client, app, True)
    saved = client.post("/api/files", content=b"a,b\n1,2\n", headers={"X-File-Name": "data.csv"}).json()
    engine = Decisions({"answer": "Two columns."}, {"answer": "Again."})
    app.state.chats.assistant.engine = engine
    url = f"/api/text/chats/{chat['id']}"
    client.post(url + "/messages", json={"content": "What is in here?", "file_ids": [saved["id"]]})
    done = finish(client, chat["id"])
    assert done["messages"][0]["files"][0]["name"] == "data.csv"
    assert "Attached file data.csv" in engine.messages[0][-1]["content"]
    branch = client.post(url + "/revise", json={"message_id": done["messages"][0]["id"]}).json()
    finish(client, branch["id"])
    assert "Attached file data.csv" in engine.messages[1][-1]["content"]


def test_remembered_facts_reach_every_chat_and_can_be_removed(client, app):
    from tests.integration.test_assistant import Decisions, create_chat, finish

    app.state.app_tools.invoke("remember", {"fact": "The user is called Dani"}, ACTOR)
    client.post("/api/memories", json={"text": "Likes short answers"})
    chat = create_chat(client, app, True)
    engine = Decisions({"answer": "Hi Dani."})
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Hi"})
    finish(client, chat["id"])
    prompt = engine.messages[0][0]["content"]
    assert "- The user is called Dani" in prompt and "- Likes short answers" in prompt
    for row in client.get("/api/memories").json():
        assert client.delete(f"/api/memories/{row['id']}").status_code == 200
    assert client.get("/api/memories").json() == []


def test_a_presentation_needs_real_slides(app):
    tools = app.state.app_tools
    one = {"name": "Breakfast", "slides": [{"title": "Breakfast", "points": ["Eggs", "Oats", "Fruit"]}]}
    with pytest.raises(UserError, match="only 1 slide"):
        tools.invoke("create_presentation", one, ACTOR)
    with pytest.raises(UserError, match="empty"):
        tools.invoke("create_presentation", {"name": "B", "slides": [{"title": "A"}, {"title": "B"}]}, ACTOR)
    assert tools.invoke("create_presentation", {**one, "single_slide": True}, ACTOR)["slides"] == 1
