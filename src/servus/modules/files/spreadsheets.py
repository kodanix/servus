"""Excel workbooks: create a finished-looking table, change cells, and summarize for the model."""

import io
import re
from datetime import date, datetime
from statistics import fmean

from servus.core.config import UserError
from servus.modules.files.calculator import calculate

MAX_ROWS, MAX_COLUMNS = 20_000, 80
# A workbook made here must never contact the internet or start a program when it is opened.
UNSAFE_FORMULA = re.compile(
    r"WEBSERVICE|FILTERXML|HYPERLINK|IMPORT(?:DATA|FEED|HTML|RANGE|XML)|\bDDE|\bCALL\s*\(|REGISTER|EXEC|RTD\s*\(|[\[\]|]",
    re.I,
)
NUMBER = re.compile(r"[-+]?(?:\d{1,3}(?:[ ,\u00a0]\d{3})+|\d+)(?:\.\d+)?")
TOTAL_WORDS = {
    "total",
    "totals",
    "sum",
    "grand total",
    "összesen",
    "gesamt",
    "summe",
    "total general",
    "итого",
    "totale",
}
ACCENT = "2F5FD0"


def cell_value(value):
    """Numbers as numbers, dates as dates, safe formulas as formulas, everything else as text."""
    if value is None or isinstance(value, bool | int | float):
        return value
    if isinstance(value, dict | list):
        value = ", ".join(map(str, value.values() if isinstance(value, dict) else value))
    text = str(value).strip()
    if text.startswith("="):
        return "'" + text if UNSAFE_FORMULA.search(text) else text
    if NUMBER.fullmatch(text) and not re.fullmatch(r"[-+]?0\d+", text):
        number = float(re.sub(r"[ ,\u00a0]", "", text))
        return int(number) if number.is_integer() and "." not in text else number
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        try:
            return datetime.strptime(text, "%Y-%m-%d").date()
        except ValueError:
            return text
    return text[:32000]


def table_rows(columns, rows):
    """Accept the shapes models write: lists in column order, or objects keyed by column name."""
    if rows and len(columns) > 1 and not any(isinstance(row, dict | list | tuple) for row in rows):
        # One flat list of all cells, row after row.
        if len(rows) % len(columns):
            raise UserError('Give each row as its own list, for example [["Rent", 500], ["Food", 300]].')
        rows = [rows[i : i + len(columns)] for i in range(0, len(rows), len(columns))]
    result = []
    for row in rows:
        if isinstance(row, dict):
            lowered = {str(key).casefold(): value for key, value in row.items()}
            row = [lowered.get(str(column).casefold()) for column in columns]
        elif not isinstance(row, list | tuple):
            row = [row]
        result.append([cell_value(value) for value in row])
    if len(result) > MAX_ROWS or any(len(row) > MAX_COLUMNS for row in result):
        raise UserError("Use at most 20,000 rows and 80 columns.")
    return result


def is_number(value):
    return isinstance(value, int | float) and not isinstance(value, bool)


def numeric_columns(columns, rows):
    found = []
    for index in range(len(columns)):
        values = [row[index] for row in rows if index < len(row) and row[index] not in (None, "")]
        if values and all(is_number(v) or (isinstance(v, str) and v.startswith("=")) for v in values):
            found.append(index)
    return found


def style_header(sheet, count):
    from openpyxl.styles import Alignment, Font, PatternFill

    for cell in sheet[1][:count]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor=ACCENT)
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    sheet.row_dimensions[1].height = 24
    sheet.freeze_panes = "A2"


def fit_columns(sheet):
    from openpyxl.utils import get_column_letter

    for index, column in enumerate(sheet.iter_cols(max_row=200), 1):
        longest = max((len(str(c.value)) for c in column if c.value is not None), default=8)
        sheet.column_dimensions[get_column_letter(index)].width = min(max(longest + 3, 11), 48)


def add_chart(sheet, kind, columns, rows, numbers):
    from openpyxl.chart import BarChart, LineChart, PieChart, Reference
    from openpyxl.chart.label import DataLabelList
    from openpyxl.utils import get_column_letter

    if not numbers or not rows:
        return
    chart = {"bar": BarChart, "line": LineChart, "pie": PieChart}[kind]()
    label = next((i for i in range(len(columns)) if i not in numbers), None)
    series = numbers[:1] if kind == "pie" else numbers[:6]
    for index in series:
        chart.add_data(
            Reference(sheet, min_col=index + 1, min_row=1, max_row=len(rows) + 1), titles_from_data=True
        )
    if label is not None:
        chart.set_categories(Reference(sheet, min_col=label + 1, min_row=2, max_row=len(rows) + 1))
    chart.title = sheet.title
    chart.height, chart.width = 9, 17
    if kind == "pie":
        chart.dataLabels = DataLabelList(
            showPercent=True, showVal=False, showSerName=False, showCatName=False
        )
    else:
        chart.x_axis.delete = chart.y_axis.delete = False
        if len(series) == 1:
            chart.legend = None
    sheet.add_chart(chart, f"{get_column_letter(len(columns) + 2)}2")


def create_workbook(title, columns, rows, *, total=False, chart="none"):
    from openpyxl import Workbook
    from openpyxl.styles import Border, Font, Side
    from openpyxl.utils import get_column_letter

    columns = [str(column).strip()[:200] or f"Column {i + 1}" for i, column in enumerate(columns)]
    rows = table_rows(columns, rows)
    if not columns:
        raise UserError("Give the table at least one column.")
    # Models like to repeat the header as the first row.
    if rows and [str(v).casefold() for v in rows[0]] == [c.casefold() for c in columns]:
        rows.pop(0)
    # They also type a total next to asking for one. A formula stays right when a value changes.
    if rows and str(rows[-1][0] if rows[-1] else "").strip(" :").casefold() in TOTAL_WORDS:
        rows.pop()
        total = True
    if not rows:
        raise UserError("The rows are missing. Give every row as its own list, in column order.")
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = re.sub(r"[\[\]:*?/\\]", " ", title).strip()[:31] or "Sheet1"
    sheet.append(columns)
    for row in rows:
        sheet.append(
            [value[1:] if isinstance(value, str) and value.startswith("'=") else value for value in row]
        )
        for cell, value in zip(sheet[sheet.max_row], row, strict=False):
            if isinstance(value, str) and value.startswith("'="):
                cell.data_type = "s"
            elif isinstance(value, float) or (isinstance(value, int) and abs(value) >= 1000):
                cell.number_format = "#,##0.00" if isinstance(value, float) else "#,##0"
            elif isinstance(value, date):
                cell.number_format = "yyyy-mm-dd"
    numbers = numeric_columns(columns, rows)
    if total and rows and numbers:
        footer = len(rows) + 2
        first_text = next((i for i in range(len(columns)) if i not in numbers), None)
        if first_text is not None:
            sheet.cell(footer, first_text + 1, "Total")
        for index in numbers:
            letter = get_column_letter(index + 1)
            cell = sheet.cell(footer, index + 1, f"=SUM({letter}2:{letter}{footer - 1})")
            cell.number_format = sheet.cell(2, index + 1).number_format
        for cell in sheet[footer]:
            cell.font = Font(bold=True)
            cell.border = Border(top=Side(style="thin", color=ACCENT))
    style_header(sheet, len(columns))
    fit_columns(sheet)
    if rows:
        sheet.auto_filter.ref = f"A1:{get_column_letter(len(columns))}{len(rows) + 1}"
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToHeight = 0
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    if chart != "none":
        add_chart(sheet, chart, columns, rows, numbers)
    return saved(workbook)


def saved(workbook):
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def cell_by_label(page, label):
    """The value belonging to a row name: models say {"Food": 350} as often as {"B3": 350}."""
    for row in page.iter_rows(min_row=2, max_row=min(page.max_row, 5000)):
        if row and str(row[0].value or "").strip().casefold() == label.casefold():
            return next((cell for cell in row[1:] if is_number(cell.value)), row[1] if len(row) > 1 else None)
    return None


def extend_charts(page, old_last, new_last):
    """Charts that showed the whole table go on showing the whole table."""
    for chart in getattr(page, "_charts", []):
        for series in chart.series:
            for source in (series.val, series.cat):
                for reference in (getattr(source, "numRef", None), getattr(source, "strRef", None)):
                    if reference and reference.f:
                        reference.f = re.sub(rf"(:\$?[A-Z]+\$?){old_last}$", rf"\g<1>{new_last}", reference.f)
                        for cache in ("numCache", "strCache"):
                            if getattr(reference, cache, None):
                                setattr(reference, cache, None)


def edit_workbook(data, *, sheet=None, cells=None, rows=None):
    from openpyxl import load_workbook
    from openpyxl.utils.cell import coordinate_from_string
    from openpyxl.utils.exceptions import CellCoordinatesException

    workbook = load_workbook(io.BytesIO(data))
    match = next((name for name in workbook.sheetnames if name.casefold() == (sheet or "").casefold()), None)
    page = workbook[match] if match else workbook.active
    changed, rows = 0, list(rows or [])
    for address, value in (cells or {}).items():
        address = str(address).strip()
        try:
            coordinate_from_string(address.upper().replace("$", ""))
            page[address.upper().replace("$", "")] = cell_value(value)
        except (CellCoordinatesException, ValueError, AttributeError):
            cell = cell_by_label(page, address)
            if cell:
                cell.value = cell_value(value)
            elif re.fullmatch(r"[^\W\d_][\w .&-]*", address) and not isinstance(value, list | dict):
                # A name that is not there yet, with its value, is a new row.
                rows.append([address, value])
            else:
                raise UserError(f"{address} is not a cell. Use addresses such as B2.") from None
        changed += 1
    if rows:
        headers = [str(cell.value or "") for cell in page[1]]
        last = page.max_row
        footer = (
            last
            if last > 2
            and any(isinstance(c.value, str) and c.value.upper().startswith("=SUM(") for c in page[last])
            else None
        )
        added = table_rows(headers, rows)
        if footer:
            # Keep the total underneath: insert above it and widen its sums.
            page.insert_rows(footer, len(added))
            for cell in page[footer + len(added)]:
                if isinstance(cell.value, str) and cell.value.startswith("=SUM("):
                    cell.value = re.sub(r":([A-Z]+)\d+\)", rf":\g<1>{footer + len(added) - 1})", cell.value)
        start = footer or last + 1
        for offset, row in enumerate(added):
            for column, value in enumerate(row, 1):
                page.cell(start + offset, column, value)
        extend_charts(page, start - 1, start - 1 + len(added))
        changed += len(added)
    if not changed:
        raise UserError("Say which cells to change, or which rows to add.")
    return saved(workbook)


def number(text):
    value = cell_value(text)
    return value if is_number(value) else None


def column_summary(rows):
    """Exact figures for each numeric column, so a small model never has to add numbers itself."""
    if len(rows) < 2:
        return []
    header, body = rows[0], rows[1:]
    summary = []
    for index, name in enumerate(header):
        cells = [row[index] for row in body if index < len(row) and str(row[index]).strip()]
        values = [v for v in map(number, cells) if v is not None]
        if values and len(values) >= max(1, len(cells) * 0.7):
            summary.append(
                {
                    "column": name,
                    "count": len(values),
                    "sum": round(sum(values), 6),
                    "average": round(fmean(values), 6),
                    "min": min(values),
                    "max": max(values),
                }
            )
    return summary


CELL = r"\$?([A-Z]{1,3})\$?(\d{1,6})"


def computed(rows):
    """The same table with simple formulas worked out: sums, averages and arithmetic between cells.

    Excel and other programs calculate a formula when they open the file. Previews and models need
    the number already here. A formula this small reader does not know stays visible as text.
    """
    from openpyxl.utils import column_index_from_string

    known, open_cells = {}, set()

    def value(row, column):
        if (row, column) in known:
            return known[row, column]
        raw = rows[row][column] if 0 <= row < len(rows) and 0 <= column < len(rows[row]) else ""
        result = cell_value(raw) if isinstance(raw, str) else raw
        if isinstance(raw, str) and raw.startswith("="):
            if (row, column) in open_cells or len(open_cells) > 200:
                raise UserError("circular")
            open_cells.add((row, column))
            try:
                result = formula(raw[1:])
            finally:
                open_cells.discard((row, column))
        known[row, column] = result
        return result

    def position(match, first=1):
        return int(match[first + 1]) - 1, column_index_from_string(match[first]) - 1

    def area(match):
        (top, left), (bottom, right) = position(match), position(match, 3)
        if (bottom - top + 1) * (right - left + 1) > 50_000:
            raise UserError("large")
        cells = [value(r, c) for r in range(top, bottom + 1) for c in range(left, right + 1)]
        return "[" + ",".join(repr(cell) for cell in cells if is_number(cell)) + "]"

    def single(match):
        found = value(*position(match))
        if found in ("", None):
            return "0"
        if not is_number(found):
            raise UserError("text")
        return f"({found!r})"

    def formula(text):
        text = re.sub(CELL + ":" + CELL, area, text.upper())
        text = re.sub(r"(?<![A-Z])" + CELL + r"(?![\d(])", single, text)
        return calculate(re.sub(r"\bCOUNT\(\[\]\)", "0", text))

    result = []
    for r, row in enumerate(rows):
        shown = []
        for c, cell in enumerate(row):
            if isinstance(cell, str) and cell.startswith("="):
                try:
                    number = value(r, c)
                    cell = str(round(number, 4)) if is_number(number) else cell
                except (UserError, IndexError, ValueError):
                    pass
            shown.append(cell)
        result.append(shown)
    return result
