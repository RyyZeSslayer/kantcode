"""Export the public fields of the housing supervision protocol registers."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re

from openpyxl import load_workbook


def article_label(value):
    text = re.sub(r"\s+", "", str(value).lower()).replace(",", ".")
    match = re.fullmatch(r"(?:ч\.?(\d+)\.?)?(?:ст\.?)?(\d+(?:\.\d+)+)", text)
    if not match or isinstance(value, datetime):
        return None
    part, article = match.groups()
    return f"ч. {part} ст. {article}" if part else f"ст. {article}"


def export(source):
    book = load_workbook(source, read_only=True, data_only=True)
    records = []
    try:
        # The remaining sheets contain reference material rather than register tables.
        for sheet_name, date_column in (("Лист1", 5), ("ч. 2 ст. 9.23 ФЛ", 4)):
            sheet = book[sheet_name]
            rows = sheet.iter_rows(min_row=3, max_col=date_column + 2, values_only=True)
            for record in rows:
                date = record[date_column]
                if not isinstance(date, datetime):
                    continue
                records.append([date.date().isoformat(), article_label(record[date_column + 1])])
    finally:
        book.close()
    if not records:
        raise ValueError("В листах реестра нет записей с датой протокола")
    return sorted(records, key=lambda record: record[0], reverse=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    args = parser.parse_args()
    output = Path(__file__).resolve().parents[1] / "src" / "supervisionRegister.json"
    records = export(args.workbook)
    output.write_text(json.dumps(records, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Протоколов: {len(records)}")
