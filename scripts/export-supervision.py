"""Export the public fields of the housing supervision protocol registers."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re

from openpyxl import load_workbook


case_number = re.compile(
    r"(?<![\w/])\d{1,3}[А-Яа-яA-Za-z]?\s*[-–−]\s*\d{1,6}(?:\s*/\s*\d{2,4})?(?![\w/]|\s*(?:час|мин)\b)",
    re.I,
)


def article_label(value):
    text = re.sub(r"\s+", "", str(value).lower()).replace(",", ".")
    match = re.fullmatch(r"(?:ч\.?(\d+)\.?)?(?:ст\.?)?(\d+(?:\.\d+)+)", text)
    if not match or isinstance(value, datetime):
        return None
    part, article = match.groups()
    return f"ч. {part} ст. {article}" if part else f"ст. {article}"


def building_address(value):
    if not isinstance(value, str):
        return None
    address = " ".join(value.split())
    # Keep the building address, removing apartment and other unit identifiers.
    address = re.split(r"\b(?:кв\.?|квартира|комната|помещение)(?=\s|\d|№)", address, maxsplit=1, flags=re.I)[0]
    return address.rstrip(" ,;") or None


def extract_case_numbers(*values):
    numbers = (
        re.sub(r"\s+", "", match.group()).replace("–", "-").replace("−", "-")
        for value in values if isinstance(value, str)
        for match in case_number.finditer(value)
    )
    return list(dict.fromkeys(numbers))


def export(source):
    book = load_workbook(source, read_only=True, data_only=True)
    records = []
    try:
        # The remaining sheets contain reference material rather than register tables.
        for sheet_name, date_column in (("Лист1", 5), ("ч. 2 ст. 9.23 ФЛ", 4)):
            sheet = book[sheet_name]
            rows = sheet.iter_rows(min_row=3, max_col=date_column + 12, values_only=True)
            for record in rows:
                date = record[date_column]
                if not isinstance(date, datetime):
                    continue
                records.append({
                    "date": date.date().isoformat(),
                    "article": article_label(record[date_column + 1]),
                    "address": building_address(record[4]) if date_column == 5 else None,
                    "cases": extract_case_numbers(record[date_column + 4], record[date_column + 6]),
                    "appeals": extract_case_numbers(record[date_column + 11]),
                })
    finally:
        book.close()
    if not records:
        raise ValueError("В листах реестра нет записей с датой протокола")
    return sorted(records, key=lambda record: record["date"], reverse=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    args = parser.parse_args()
    output = Path(__file__).resolve().parents[1] / "src" / "supervisionRegister.json"
    records = export(args.workbook)
    output.write_text(json.dumps(records, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Протоколов: {len(records)}")
