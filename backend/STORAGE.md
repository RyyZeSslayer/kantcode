# Перенос обращений и браузерной базы

Выполняйте команды из каталога backend. Нужны MySQL 8, Python и доступ к выбранной базе. Перед переносом существующей базы сделайте резервную копию. Схема создаёт отсутствующие таблицы. Существующую stats с данными, загруженными другим способом, сначала сверяют с источником.

    python3 -m venv .venv
    .venv/bin/pip install -r requirements.txt
    mysql --login-path=housing housing < storage.sql
    export MYSQL_DATABASE=housing

Задайте MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD в окружении сервера. Для импорта нужен пользователь с правами SELECT, INSERT, UPDATE. Для установки схемы используйте отдельный административный доступ. Не помещайте параметры подключения в Vite.

## Исторические обращения

Входной файл — полный JSON-массив в UTF-8. Имя источника должно оставаться одинаковым при повторной загрузке того же набора. Совпадающие обращения внутри одного файла сохраняются с учётом числа повторов. Исправленная исходная строка считается новой записью, поэтому для обновления ранее загруженных записей нужен стабильный идентификатор поставщика.

    .venv/bin/python -m app.migrate_storage appeals /private/path/appeals.json --source municipal-register
    .venv/bin/python -m app.migrate_storage appeals /private/path/appeals.json --source municipal-register --apply

## Дела, письма и вложения демобазы

Разместите docs/migrate.html рядом с рабочей страницей и откройте его в том же браузере, профиле и на том же origin. Сделайте экспорт отдельно для каждого профиля с нужными изменениями. Копии содержат персональные данные и вложения. Храните их вне публичной директории. Импорт сохраняет каждый отдельный снимок, не объединяя дела из разных профилей.

    .venv/bin/python -m app.migrate_storage browser /private/path/browser.json
    .venv/bin/python -m app.migrate_storage browser /private/path/browser.json --apply

Сверьте число строк stats, снимков pulse_browser_snapshots и вложений pulse_snapshot_files с результатом проверки. Для больших видео проверьте max_allowed_packet. Режим без --apply проверяет файл без подключения к серверу. Импорт браузера создаёт архивную копию состояния. Действующие демокабинеты по-прежнему используют localStorage.
