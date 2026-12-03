"""
Скрипт для разделения appeals.json на отдельные файлы по типу (subject) и округу (agency).

Структура вывода:
output/
├── <subject>/
│   ├── <agency>.json
│   └── ...
└── ...

Использование:
    python generate_json.py [--input appeals.json] [--output output]
"""

import json
import re
import argparse
from pathlib import Path
from collections import defaultdict


def sanitize_filename(name: str) -> str:
    """Заменяет недопустимые символы в имени файла на подчёркивания."""
    # Заменяем всё, кроме букв, цифр, дефисов, подчёркиваний и точек
    sanitized = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', name)
    # Убираем пробелы по краям и заменяем внутренние пробелы на подчёркивания
    sanitized = sanitized.strip().replace(' ', '_')
    # Ограничиваем длину
    return sanitized[:100] or 'unknown'


def main():
    parser = argparse.ArgumentParser(description='Разделить обращения по типам и округам')
    parser.add_argument('--input', '-i', default='appeals.json', help='Входной JSON файл')
    parser.add_argument('--output', '-o', default='output', help='Директория для результата')
    args = parser.parse_args()

    input_path = Path(args.input)
    output_dir = Path(args.output)

    if not input_path.exists():
        print(f"Ошибка: файл {input_path} не найден")
        return

    print(f"Чтение {input_path}...")
    with open(input_path, 'r', encoding='utf-8') as f:
        appeals = json.load(f)

    print(f"Загружено {len(appeals)} обращений")

    # Группировка: subject -> agency -> list of appeals
    grouped = defaultdict(lambda: defaultdict(list))
    for appeal in appeals:
        subject = appeal.get('subject', 'Без_тематики') or 'Без_тематики'
        agency = appeal.get('agency', 'Неизвестное_ведомство') or 'Неизвестное_ведомство'
        grouped[subject][agency].append(appeal)

    # Запись файлов
    total_files = 0
    for subject, agencies in grouped.items():
        safe_subject = sanitize_filename(subject)
        subject_dir = output_dir / safe_subject
        subject_dir.mkdir(parents=True, exist_ok=True)

        for agency, items in agencies.items():
            safe_agency = sanitize_filename(agency)
            file_path = subject_dir / f"{safe_agency}.json"

            with open(file_path, 'w', encoding='utf-8') as f:
                json.dump(items, f, ensure_ascii=False, indent=2)

            total_files += 1

    print(f"Готово! Создано {total_files} файлов в директории '{output_dir}'")
    print(f"Типов обращений: {len(grouped)}")
    for subject in sorted(grouped.keys()):
        print(f"  - {subject}: {len(grouped[subject])} округов")


if __name__ == '__main__':
    main()
