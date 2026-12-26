# PELIX — инструкции для агентов и следующих запусков OpenCode

## Цель проекта
Полноценный Windows-браузер **PELIX** на Electron 45 (Chromium). Утверждённое название не менять. Интерфейс по умолчанию — русский; код, документация и коммиты — на русском/английском.

## Жёсткие правила
1. Официальный логотип — только `assets/brand/original/pelix-logo-original.png` (не изменять). Все варианты и иконки генерируются из него скриптом `scripts/build-assets.ps1`.
2. Не добавлять функции из раздела 34 ТЗ: AI-режим, VPN-сервер, генератор паролей, заметки, RSS, тест скорости, чтение вслух, автообновление страниц, автоудаление дубликатов, автозатемнение, жесты мышью, автосмену поисковика по языку, импорт из браузеров, HTML-импорт/экспорт закладок, PWA, системная запись экрана, скриншоты рабочего стола, калькулятор/календарь/конвертеры в тулбаре.
3. Никакой телеметрии и скрытых сетевых запросов. Каждое сетевое обращение документируется в `docs/NETWORK.md` и имеет переключатель/условие.
4. Не оставлять фиктивных кнопок и заглушек, выданных за готовое. Нереализованное честно указывать в `docs/LIMITATIONS.md`, `TASKS.md`.
5. Тексты интерфейса — только через систему локализации (`locales/*.json`), не зашивать в HTML/JS.
6. Пользовательские данные — только в `%APPDATA%\PELIX`; запись JSON — атомарная (tmp + rename) через `main/store.js`.
7. Безопасность renderer: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` для chrome/overlay; у контентных вкладок — отдельный минимальный preload.
8. Не запускать фоновые процессы, когда модуль выключен. Helper-процессы завершаются вместе с браузером (stdin pipe + kill на выходе).
9. Автозапуск с Windows не добавлять. После закрытия всех окон приложение завершается полностью.
10. После значимого этапа: тесты → обновить `TASKS.md`/`ROADMAP.md` → `git commit`.

## Окружение (локальные инструменты, не коммитятся)
- Node.js 26.15.1 LTS: `.tools/node/node-v26.15.1-win-x64/node.exe` (npm — `npm.cmd`, не `npm.ps1`).
- Inno Setup 7.1.1: `.tools/InnoSetup/ISCC.exe`.
- .NET Framework csc: `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`.
- PowerShell 5.1, Python 3.14.7. Visual Studio и .NET SDK отсутствуют — C# только через csc .NET Framework 4.
- Пользователь без прав администратора: установщик только per-user (`PrivilegesRequired=lowest`, каталог по умолчанию `{localappdata}\Programs\PELIX`).

Команды (PowerShell):
```powershell
$node = '.tools\node\node-v26.15.1-win-x64'
$env:Path = (Resolve-Path $node).Path + ';' + $env:Path
& "$node\npm.cmd" test
& "$node\node.exe" tests\e2e.js
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-helpers.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-installer.ps1
```

## Архитектура (кратко)
- `main/main.js` — точка входа, `app.setPath('userData')`, протокол `pelix://` и `pelix-media://`, запуск сервисов.
- `main/browser-window.js` — окно: `BaseWindow` + `chromeView` (верхняя панель) + `tabLayer` (`WebContentsView` вкладок) + `overlayView` (поповеры/меню/модальные окна). Слой chrome не перекрывает контент; всплывающие элементы рисуются в overlay.
- `main/profile-context.js` — всё состояние одного профиля: настройки, вкладки, закладки, история, загрузки, фильтры, сессия, расширения, пароли.
- `main/tab-manager.js`, `main/tab.js` — вкладки, сон, группы, split.
- `main/network.js` + `main/adblock/*` — session webRequest (блокировка, cookies, URLhaus), permissions.
- `preload/chrome-preload.js` — API для chrome UI и overlay (`window.pelixChrome`).
- `preload/internal-preload.js` — API внутренних страниц `pelix://` (`window.pelix`).
- `preload/page-preload.js` — минимальный мост для веб-страниц: Media Session, формы/автозаполнение, уведомления, перевод.
- `renderer/chrome` — панель браузера; `renderer/overlay` — поповеры; `renderer/internal` — стартовая, настройки, загрузки, история, закладки, монитор, пароли.
- `locales/ru.json`, `locales/en.json` — словари.

## Сохранение прогресса
- Статусы в `TASKS.md`: `[x]` готово и проверено, `[~]` в разработке, `[ ]` ожидает, `[!]` требует проверки, `[-]` не реализовано/ограничение, `[BLOCKED]` заблокировано.
- Перед завершением сессии обновить `docs/HANDOFF.md`: что сделано, что проверено, какие ошибки остались, следующая задача.
