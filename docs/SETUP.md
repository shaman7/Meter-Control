# Настройка Google Apps Script

1. Создайте Google Таблицу или откройте существующую.
2. Перейдите в **Расширения → Apps Script**.
3. Скопируйте содержимое `backend/GoogleAppsScript.gs` в проект скрипта.
4. При необходимости задайте Script Properties:
   - `API_TOKEN` — общий токен клиента и backend;
   - `SPREADSHEET_ID` — ID таблицы, если скрипт не привязан к ней;
   - `DRIVE_FOLDER_ID` — папка для фотографий;
   - `OCR_API_URL`, `OCR_API_KEY` — параметры внешнего OCR API.
5. Разверните скрипт как Web App и укажите URL `/exec` в настройках приложения.

## Действия API
- `ping` — проверка доступности и версии backend.
- `syncReading` — создать или обновить запись по ID.
- `deleteReading` — удалить запись по ID.
- `ocr` — передать изображение внешнему OCR endpoint.

Не публикуйте `API_TOKEN` и `OCR_API_KEY` в репозитории. Храните их только в Script Properties и настройках приложения.
