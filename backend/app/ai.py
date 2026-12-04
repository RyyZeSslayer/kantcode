import os
import json
import mysql.connector
from gigachat import GigaChat
from gigachat.models import Chat, Messages, MessagesRole, Function, FunctionParameters

# 1. Настройки
GIGACHAT_KEY = "MDFhMTY5MDUtMmYzOS03YTlmLTkxYjAtOTBiMjkzNGE3Nzk1OjdjN2ZhZGMzLTJlOTQtNDUyMS05NzkyLWFiMWVhZTA0MTNjMg==" # Вставьте ваш Authorization Key
DB_CONFIG = {
    "host": "localhost",
    "user": "chih",
    "password": "3125", # Пароль от gigachat_reader
    "database": "chih"
}

# Инициализация клиента
giga = GigaChat(credentials=GIGACHAT_KEY, verify_ssl_certs=False, model="GigaChat-2-Max")

# 2. Системный промпт
SYSTEM_PROMPT = """
Ты — интеллектуальный помощник, который работает с базой данных MySQL магазина.
Схема БД:
Таблица `products` (товары):
- `id` (INT) - идентификатор
- `name` (VARCHAR) - название товара
- `price` (INT) - цена в рублях
- `category` (VARCHAR) - категория

Правила:
1. Всегда используй функцию `execute_sql_query` для получения данных.
2. Генерируй только запросы SELECT. Никаких DELETE, UPDATE, DROP.
3. Если просят отсортировать, используй ORDER BY.
4. Отвечай пользователю на основе полученных данных из функции. Не выдумывай данные.
"""

# 3. Описание функции для GigaChat
db_function = Function(
    name="execute_sql_query",
    description="Выполняет SQL-запрос SELECT к БД MySQL и возвращает JSON.",
    parameters=FunctionParameters(
        type="object",
        properties={
            "sql_query": {
                "type": "string",
                "description": "SQL-запрос SELECT."
            }
        },
        required=["sql_query"]
    )
)

# 4. Функция выполнения SQL
def execute_sql_on_server(sql_query: str) -> str:
    if not sql_query.strip().upper().startswith("SELECT"):
        return json.dumps({"error": "Разрешены только SELECT запросы."})

    try:
        conn = mysql.connector.connect(**DB_CONFIG)
        cursor = conn.cursor(dictionary=True)
        cursor.execute(sql_query)
        result = cursor.fetchall()
        return json.dumps(result, ensure_ascii=False, default=str)
    except mysql.connector.Error as err:
        return json.dumps({"error": f"Ошибка БД: {err}"})
    finally:
        if 'conn' in locals() and conn.is_connected():
            cursor.close()
            conn.close()

# 5. Основная логика
def process_user_query(user_query: str):
    messages = [
        Messages(role=MessagesRole.SYSTEM, content=SYSTEM_PROMPT),
        Messages(role=MessagesRole.USER, content=user_query)
    ]

    print(f"👤 Пользователь: {user_query}")
    chat_request = Chat(model="GigaChat-2-Max", messages=messages, functions=[db_function])
    response = giga.chat(chat_request)
    response_message = response.choices[0].message

    if response_message.function_call:
        function_name = response_message.function_call.name
        arguments = json.loads(response_message.function_call.arguments)
        
        if function_name == "execute_sql_query":
            sql_to_run = arguments.get("sql_query")
            print(f"🤖 GigaChat сгенерировал SQL: {sql_to_run}")

            sql_result = execute_sql_on_server(sql_to_run)
            
            messages.append(response_message)
            messages.append(
                Messages(role=MessagesRole.FUNCTION, content=sql_result, name=function_name)
            )

            final_request = Chat(model="GigaChat-2-Max", messages=messages)
            final_response = giga.chat(final_request)
            return final_response.choices[0].message.content

    return response_message.content

# 6. Тест
if __name__ == "__main__":
    question = "Выведи 3 самых дорогих смартфона"
    answer = process_user_query(question)
    print("\n✅ Ответ GigaChat:")
    print(answer)




