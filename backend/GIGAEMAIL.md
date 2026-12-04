# GigaEmail

Отдельный процесс Python, без GigaCowork. Запуск из backend:

```bash
python -m app.gigaemail
```

Добавить в локальный .env:

```dotenv
EMAIL_ENABLED=true
EMAIL_ADDRESS=
EMAIL_APP_PASSWORD=
EMAIL_POLL_INTERVAL=60
EMAIL_AI_TEXT_APPROVED=false
EMAIL_AUTO_SEND=false
GIGACHAT_KEY=
GIGACHAT_MODEL=GigaChat
```

Используйте тестовый Gmail, включите POP для новых писем, сохранение копий и пароль приложения. GIGACHAT_KEY использует существующую OAuth-интеграцию. Включайте EMAIL_AI_TEXT_APPROVED только после разрешения передачи текста внешнему сервису. Не включайте автоматическую отправку до проверки справочника, правил маршрутизации и защиты персональных данных.

Локальный mail_companies.json — массив объектов address, email, verified. Адрес должен совпадать с извлеченным адресом после нормализации. verified=true только для проверенных записей. Не добавляйте реальные контакты или письма в Git.

SQLite gigaemail.sqlite3 хранит очередь. Статусы inspector и ready требуют просмотра, sending и processing после аварии требуют ручной сверки. sent означает принятие SMTP, не подтверждение доставки. Вложения не пересылаются автоматически. Интерфейс инспектора и ручная отправка пока не подключены.

Для локального просмотра очереди:
```bash
python -c "import sqlite3; c=sqlite3.connect('gigaemail.sqlite3'); print(c.execute('SELECT uid,status,reason,draft FROM mail').fetchall())"
```

Не запускайте несколько экземпляров процесса. Перед эксплуатацией нужны тесты, политика хранения и доступа к базе, обработка аварийного восстановления и проверка маршрутизации.
