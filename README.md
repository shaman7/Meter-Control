# Meter Control

**Текущая версия: v1.6.0**

Автономное веб-приложение для учёта показаний коммунальных счётчиков: газ, электричество и вода (единый тип «Вода»).

## Структура репозитория

- `index.html` — стартовая страница GitHub Pages.
- `src/current/Meter-Control.html` — актуальный исходник приложения.
- `manifest.webmanifest`, `sw.js`, `icons/` — установка PWA и офлайн-кеш.
- `releases/` — архив версий приложения.
- `backend/GoogleAppsScript.gs` — backend для Google Sheets, Drive и OCR.
- `docs/` — архитектура, настройка и описание реализации.

## Архив версий

Все HTML-файлы ниже проверены по встроенному номеру версии. Текущий исходник v1.6.0 находится в `src/current/`.

| Версия | Файл |
|---|---|
| v1.0.2 | [Открыть](releases/Meter-Control-v1.0.2.html) |
| v1.0.3 | [Открыть](releases/Meter-Control-v1.0.3.html) |
| v1.0.4 | [Открыть](releases/Meter-Control-v1.0.4.html) |
| v1.0.5 | [Открыть](releases/Meter-Control-v1.0.5.html) |
| v1.0.6 | [Открыть](releases/Meter-Control-v1.0.6.html) |
| v1.0.7 | [Открыть](releases/Meter-Control-v1.0.7.html) |
| v1.0.8 | [Открыть](releases/Meter-Control-v1.0.8.html) |
| v1.0.9 | [Открыть](releases/Meter-Control-v1.0.9.html) |
| v1.1.0 | [Открыть](releases/v1.1.0/Meter-Control-v1.1.0.html) |
| v1.2.0 | [Открыть](releases/v1.2.0/Meter-Control-v1.2.0.html) |
| v1.3.0 | [Открыть](releases/v1.3.0/Meter-Control-v1.3.0.html) |
| v1.4.0 | [Открыть](releases/v1.4.0/Meter-Control-v1.4.0.html) |
| v1.5.0 | [Открыть](releases/v1.5.0/Meter-Control-v1.5.0.html) |
| v1.6.0 | [Открыть](releases/v1.6.0/Meter-Control-v1.6.0.html) |

## Быстрый запуск

Откройте `src/current/Meter-Control.html` в современном браузере. Приложение работает локально, хранит записи в IndexedDB. Для синхронизации настройте Google Apps Script по [инструкции](docs/SETUP.md).

## Документация

- [Архитектура](docs/ARCHITECTURE.md)
- [Настройка Google Apps Script](docs/SETUP.md)
- [Реализация и состав функций](docs/IMPLEMENTATION.md)
- [История изменений](CHANGELOG.md)
- [Отчёт о проверках](TEST-REPORT.md)

## Правило хранения релизов

Архивные HTML-файлы не редактируются при дальнейшей разработке. Новая версия получает отдельный файл в `releases/`; текущая разработка ведётся в `src/current/`.

## Несколько квартир (v1.4.0)

- Все квартиры хранятся в одной базе IndexedDB.
- Показания, счётчики и тарифы разделяются по `apartmentId`.
- Старые данные автоматически относятся к квартире «Основная».
- JSON-резервная копия содержит все квартиры и их показания.
- Выбранная папка предназначена для ручного сохранения JSON-копии; сама рабочая база остаётся в IndexedDB браузера.
- Google Sheets sync добавляет поля `ApartmentId` и `ApartmentNumber`.


## v1.5.0 — PWA
- Установка на Windows, Android и iPhone/iPad средствами браузера.
- Офлайн-запуск после первой загрузки через Service Worker.
- Данные и фотографии остаются в локальной IndexedDB; backend не обязателен.
- Инструкция: [docs/PWA.md](docs/PWA.md).
- GitHub Pages: включить в Settings → Pages, Deploy from a branch → `main` → `/ (root)`.


## v1.6.0 — первый запуск и резервные копии
- Добавлена стартовая подсказка для квартиры без показаний: переход к первому показанию, тарифам и управлению квартирами.
- Подсказка скрывается отдельно для каждой квартиры и не мешает обычной работе.
- Добавлено напоминание о резервной копии после 30 дней без нового экспорта; напоминание можно отложить на неделю.
- Экспорт JSON сбрасывает напоминание. Данные по-прежнему хранятся в IndexedDB и не отправляются в облако автоматически.
- Инструкция: [docs/QUICK-START.md](docs/QUICK-START.md).
