# PELIX

**PELIX** — приватный браузер для Windows на Electron 45 (Chromium 156) с игровым режимом, встроенной блокировкой рекламы/трекеров и глубокой персонализацией стартовой страницы. Интерфейс по умолчанию русский, второй язык — английский.

## Возможности

- **Новая вкладка** в красно-чёрном неоне: полноэкранный арт «кровавое затмение», рейка только с иконками, часы и погода, hero-блок PELIX, поиск с выбором поисковика, 6×2 срезанных плиток с бренд-иконками, широкая музыкальная панель внизу.
- **Вкладки и окна**: закрепление, дублирование, mute, сон фоновых вкладок, перетаскивание, группы, рабочие пространства, Split View (2 панели), вертикальные вкладки, приватные окна.
- **Профили**: изоляция данных и сессий (до 4 профилей), переключение, переименование, удаление.
- **Приватность**: EasyList + EasyPrivacy, косметические фильтры, белый список, cookies-политики, разрешения сайтов, приватные окна с одноразовой сессией. Без телеметрии и скрытых запросов — все соединения перечислены в [`docs/NETWORK.md`](docs/NETWORK.md).
- **Пароли**: локальное хранилище scrypt + AES-256-GCM, мастер-пароль, autofill.
- **Загрузки**: очередь, пауза/возобновление, история, проверка Microsoft Defender.
- **Расширения**: установка из папки, CRX или по ID Chrome Web Store, включение/отключение/удаление/обновление.
- **Game Mode**: всегда включён и не отключается, автоопределение полноэкранных игр (Win32 helper), 4 профиля производительности, сон вкладок, memory guard, пауза живых обоев; вход/выход из игры не сворачивает, не разворачивает и не открывает окна браузера.
- **Мониторинг системы**: реальные CPU/RAM/GPU/сеть через нативный helper `Pelix.SysHelper.exe` (внутренний сервис для Adaptive Performance, без отдельной страницы и виджетов).
- **Музыка**: метаданные Media Session, управление для Spotify, YouTube Music, VK Музыка, Яндекс Музыки, громкость.
- **Персонализация**: встроенные и пользовательские темы, пресеты оформления (в т.ч. минималистичный **GX Minimal**), попап «Быстрая настройка» (Easy Setup), библиотека «Мои темы» с экспортом/импортом `.pelix-theme.json`, обои, звуки, темы курсоров (встроенные SVG и импорт `.cur/.ani/.png`), эффекты, настройка раскладки и панели инструментов.
- **Прочее**: перевод страницы/выделения, скриншот всей страницы, горячие клавиши с переназначением, резервные копии сессии, очистка данных, клиент обновлений по HTTPS-манифесту.

## Установка

Готовые сборки:

- установщик (per-user, без прав администратора): `dist\installer\PELIX-Setup-1.0.0.exe`;
- портативная папка: `dist\PELIX-win32-x64\PELIX.exe`.

Подробнее — [`INSTALL.md`](INSTALL.md).

## Данные пользователя

Всё хранится локально в `%APPDATA%\PELIX` (профили, настройки, история, закладки, пароли, кэш фильтров, логи). Запись JSON атомарная (tmp + rename). Приложение не создаёт автозапуск и полностью завершается после закрытия окон.

## Разработка

Локальные инструменты лежат в `.tools\` (не коммитятся): Node.js 26.15.1, Inno Setup 7.1.1.

```powershell
$node = '.tools\node\node-v26.15.1-win-x64'
& "$node\node.exe" --test tests\unit\          # юнит-тесты (12)
& "$node\node.exe" tests\e2e.js                # E2E в реальном Electron (16)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-assets.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-helpers.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\package.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-installer.ps1
```

Запуск из исходников: `node_modules\electron\dist\electron.exe .`

Пересборка обоев по умолчанию: `electron scripts\render-wallpaper.js assets\wallpapers\crimson-eclipse.svg assets\wallpapers\crimson-abyss.png 1920 1080 assets\wallpapers\thumbs\crimson-abyss.png`.

## Документация

- [`INSTALL.md`](INSTALL.md) — установка, обновление, удаление.
- [`docs/NETWORK.md`](docs/NETWORK.md) — все сетевые соединения.
- [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) — честный список ограничений (включая URLhaus и отсутствие RSS/новостей).
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/TECH_RESEARCH.md`](docs/TECH_RESEARCH.md) — архитектура и исследование.
- [`docs/QA-REPORT.md`](docs/QA-REPORT.md) — отчёт о проверке.
- [`docs/HANDOFF.md`](docs/HANDOFF.md) — передача следующей сессии.
- [`TASKS.md`](TASKS.md), [`ROADMAP.md`](ROADMAP.md) — статусы задач и этапов.
