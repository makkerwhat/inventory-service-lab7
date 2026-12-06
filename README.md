# Сервіс інвентаризації (Лабораторна робота № 7)

Веб-сервіс на Node.js + Express 5 із базою даних PostgreSQL у Docker для обліку речей (ноутбуків, проєкторів, меблів тощо) із підтримкою завантаження та перегляду фотографій.

---

## Запуск проєкту

1. Створіть файл `.env` на основі `.env.sample`:
   `cp .env.sample .env`
2. Запустіть сервіс і базу даних однією командою:
   `docker compose up -d --build`
3. Сервіс буде доступний за адресою: `http://localhost:8080`
   - Форма реєстрації: `http://localhost:8080/RegisterForm.html`
   - Форма пошуку: `http://localhost:8080/SearchForm.html`
   - Документація Swagger UI: `http://localhost:8080/docs`

---

## Специфікація API (Частина 2)

Усі відповіді з помилками мають єдину структуру JSON:
`{"error": "Опис причини помилки"}`

### Таблиця маршрутів та операцій

| Операція | Метод | Шлях | Content-Type запиту | Параметри та поля запиту | Можливі коди відповіді та Content-Type |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Форма реєстрації речі** | `GET` | `/RegisterForm.html` | — | Відсутні | `200 OK` (`text/html`)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: GET`) |
| **Форма пошуку речі** | `GET` | `/SearchForm.html` | — | Відсутні | `200 OK` (`text/html`)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: GET`) |
| **Документація Swagger** | `GET` | `/docs` | — | Відсутні | `200 OK` (`text/html`) |
| **Реєстрація нової речі** | `POST` | `/register` | `multipart/form-data` | `inventory_name` (`string`, **обов'язково**)<br>`description` (`string`, необов'язково)<br>`photo` (`file` — image/*, необов'язково) | `201 Created` (`text/html` або `application/json` за `Accept`, заголовок `Location: /inventory/{id}`)<br>`400 Bad Request` (`application/json` — відсутня назва або файл не є зображенням)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: POST`) |
| **Отримання списку всіх речей** | `GET` | `/inventory` | — | Відсутні | `200 OK` (`application/json` — масив об'єктів речей із `photo_url`)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: GET`) |
| **Отримання однієї речі** | `GET` | `/inventory/{id}` | — | Path: `id` (`integer`, **обов'язково**) | `200 OK` (`application/json` — об'єкт речі з `photo_url`)<br>`400 Bad Request` (`application/json` — некоректний формат `id`)<br>`404 Not Found` (`application/json` — річ не знайдено)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: GET, PUT, DELETE`) |
| **Оновлення назви та/або опису речі** | `PUT` | `/inventory/{id}` | `application/json` | Path: `id` (`integer`, **обов'язково**)<br>Body: `name` (`string`, необов'язково), `description` (`string`, необов'язково) — має бути передано хоча б одне поле; `name` не може бути порожнім | `200 OK` (`application/json` — оновлений об'єкт речі)<br>`400 Bad Request` (`application/json` — некоректний `id`, порожня назва або немає полів для оновлення)<br>`404 Not Found` (`application/json` — річ не знайдено)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: GET, PUT, DELETE`) |
| **Видалення речі з обліку** | `DELETE` | `/inventory/{id}` | — | Path: `id` (`integer`, **обов'язково**) | `204 No Content` (порожнє тіло; файл фото видаляється з диска)<br>`400 Bad Request` (`application/json` — некоректний формат `id`)<br>`404 Not Found` (`application/json` — річ не знайдено)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: GET, PUT, DELETE`) |
| **Отримання фото речі** | `GET` | `/inventory/{id}/photo` | — | Path: `id` (`integer`, **обов'язково**) | `200 OK` (`image/jpeg`, `image/png`, `image/webp` тощо — відображається в браузері як зображення)<br>`400 Bad Request` (`application/json` — некоректний формат `id`)<br>`404 Not Found` (`application/json` — річ не знайдено або фото не завантажене)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: GET, PUT`) |
| **Заміна фото речі** | `PUT` | `/inventory/{id}/photo` | `multipart/form-data` | Path: `id` (`integer`, **обов'язково**)<br>Body: `photo` (`file` — image/*, **обов'язково**) | `200 OK` (`application/json` — оновлений об'єкт речі; старий файл фото видаляється з диска)<br>`400 Bad Request` (`application/json` — некоректний `id`, файл не передано або він не є зображенням)<br>`404 Not Found` (`application/json` — річ не знайдено)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: GET, PUT`) |
| **Пошук речі за ID (через форму)** | `POST` | `/search` | `application/x-www-form-urlencoded` | `id` (`integer`, **обов'язково**)<br>`has_photo` (`string` `"on"`, необов'язково — прапорець додавання посилання на фото) | `200 OK` (`text/html` або `application/json` за `Accept` — дані речі з `photo_url` або без нього)<br>`400 Bad Request` (`application/json` — некоректний або порожній `id`)<br>`404 Not Found` (`application/json` — річ не знайдено)<br>`405 Method Not Allowed` (`application/json`, заголовок `Allow: POST`) |

---

### Структура JSON-об'єкта речі

`{"id": 1, "name": "Ноутбук Lenovo ThinkPad", "description": "Аудиторія 204, інв. №1042", "photo_url": "http://localhost:8080/inventory/1/photo", "created_at": "2026-12-06T14:00:00.000Z"}`

*(Якщо фото для речі не завантажене, поле `photo_url` має значення `null`).*

---

## Тестування та перевірка збереження даних

- Імпортуйте файл `collection.json` у Postman (використовується змінна `{{baseUrl}} = http://localhost:8080`).
- Для перевірки збереження даних виконайте `docker compose down` і повторно `docker compose up -d`: записи у PostgreSQL та файли фотографій у volume `uploads_data` залишаються без змін.
