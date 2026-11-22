"""Bounded CSV inspection with decimal arithmetic, never model-invented values."""

import csv
import io
import re
from collections import Counter
from decimal import Decimal, InvalidOperation, localcontext

from servus.core.config import UserError

NUMBER = re.compile(r"^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$")


def review_csv(text):
    try:
        dialect = csv.Sniffer().sniff(text[:8192], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    try:
        rows = []
        for row in csv.reader(io.StringIO(text), dialect):
            if any(value.strip() for value in row):
                rows.append(row)
            if len(rows) > 10001 or len(row) > 100:
                raise UserError("Use at most 10,000 data rows and 100 columns.")
    except csv.Error as exc:
        raise UserError("This table could not be parsed. Use UTF-8 CSV with a header row.") from exc
    if len(rows) < 2 or len(rows) > 10001 or len(rows[0]) > 100:
        raise UserError("Use a CSV header and 1–10,000 data rows, with at most 100 columns.")
    headers, data = rows[0], rows[1:]
    duplicate_rows = sum(count - 1 for count in Counter(tuple(row) for row in data).values() if count > 1)
    irregular = sum(len(row) != len(headers) for row in data)
    columns = []
    for index, header in enumerate(headers):
        values = [row[index].strip() if index < len(row) else "" for row in data]
        numeric = []
        for value in values:
            if NUMBER.fullmatch(value) and len(value) <= 60:
                try:
                    numeric.append(Decimal(value))
                except InvalidOperation:
                    pass
        with localcontext() as arithmetic:
            arithmetic.prec = 128  # Two 60-character extrema plus at most five carry digits.
            total = str(sum(numeric, Decimal(0))) if numeric else None
        columns.append(
            {
                "name": header or f"Column {index + 1}",
                "missing": sum(not value for value in values),
                "numeric_values": len(numeric),
                "sum": total,
                "min": str(min(numeric)) if numeric else None,
                "max": str(max(numeric)) if numeric else None,
            }
        )

    def escape(value):
        return str(value).replace("|", "\\|").replace("\n", " ")

    lines = [
        f"# Table review\n\nData rows: {len(data)}\n\nDuplicate rows: {duplicate_rows}\n\nRows with a different column count: {irregular}",
        "| Column | Missing | Decimal values | Sum | Minimum | Maximum |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    lines += [
        "| "
        + " | ".join(
            escape(column.get(key) if column.get(key) is not None else "—")
            for key in ("name", "missing", "numeric_values", "sum", "min", "max")
        )
        + " |"
        for column in columns
    ]
    lines.append(
        "\nOnly unambiguous decimal notation is counted. Currency symbols, thousands separators, localized decimal commas and leading-zero identifiers are not guessed. Numeric identifiers may still be included; review column meaning before using totals. No source rows were changed."
    )
    return {
        "text": "\n".join(lines),
        "table": {
            "rows": len(data),
            "duplicate_rows": duplicate_rows,
            "irregular_rows": irregular,
            "columns": columns,
        },
    }
