# PELIX Chromium Prototype (CEF 158) — проверочный стенд

> ⚠️ **Это НЕ новый PELIX и НЕ конечная архитектура.** Это временный проверочный прототип, который доказывает, что Chromium-движок запускается в собственном Windows-окне и выполняет базовые браузерные механики. Оригинальный PELIX 1.0.0 на Electron остаётся в корне репозитория без изменений и продолжает работать как раньше. Полный Chromium из исходников на этой машине не собран (нет MSVC/Windows SDK/прав администратора) — см. `CHROMIUM_ARCHITECTURE_AUDIT.md` §5.

## Что это

- C# WinForms (net462, x64) + **CefSharp.WinForms 158.0.70** → `chromiumembeddedframework.runtime.win-x64 158.0.7` = CEF `r158.0.7+g8900448+chromium-158.0.8127.108`.
- Собственное окно без системной рамки в цветах PELIX, панель вкладок, тулбар с омнибоксом, кнопки окна.
- Вкладки: создать/закрыть/переключить (`Ctrl+T`, `Ctrl+W`, `Ctrl+Tab`, `Ctrl+Shift+Tab`, `Ctrl+1..9`), закрепить, дублировать, перетащить, закрыть остальные; `window.open` открывает новую вкладку PELIX, а не отдельное окно.
- Навигация: URL или поиск Google, `Ctrl+L`, `F5`/`Ctrl+R`, `Alt+←`/`Alt+→`, `https://`.
- Локальная стартовая страница с официальным логотипом PELIX (`resources/newtab.html`).
- Профили: `profiles.json`, отдельный Chromium-раздел на профиль, создание/переключение, изоляция cookies/localStorage.
- Сессия: `session.json` (атомарная запись), восстановление, ленивое создание фоновых вкладок.
- Приватный режим: `--private`, одноразовый раздел, удаляемый после выхода, без записи сессии.
- Хранение: `%APPDATA%\PELIX-Chromium\` (или `--userdata=<dir>`); реальные данные `%APPDATA%\PELIX\` не затрагиваются.

## Ограничения (честно)

- **Chromium sandbox отключён**: CefSharp 158.0.70 в `CefSettingsBase.h` задаёт `no_sandbox = true`, все субпроцессы (`CefSharp.BrowserSubprocess.exe`) запускаются с `--no-sandbox`. Это нарушает требование «sandbox не отключать», поэтому прототип **нельзя поставлять пользователям** и не рекомендуется использовать для повседневного просмотра сайтов. В полном Chromium sandbox будет включён.
- Нет оригинального интерфейса PELIX (`renderer/`): нет настроек, истории, закладок, загрузок, паролей, расширений, блокировщика, музыки, Game Mode/HUD, монитора, перевода, PiP, тем/обоев/звуков/курсоров/библиотек, сайдбара, split view, групп/workspace, кастомизации панели, splash/accounts.
- Тексты интерфейса прототипа захардкожены по-русски (правило AGENTS.md о локалях через `locales/*.json` относится к продукту; в прототипе это осознанное исключение).
- Chromium 158.0.8127.108 — на один milestone старше пина цели **159.0.8154.113**.
- Нет пользовательского выбора загрузок/скачивания файлов (только просмотр страниц), нет DevTools по умолчанию (CDP включается флагом `--remote-debugging-port`).

## Сборка и запуск

Требуется .NET 8 SDK (`C:\Program Files\dotnet\dotnet.exe`); NuGet-пакеты восстанавливаются из `nuget.org`.

```powershell
cd C:\Users\User01\PELIX\prototype\Pelix.ChromiumProto
& 'C:\Program Files\dotnet\dotnet.exe' build -c Release
# результат: bin\Release\net462\win-x64\Pelix.ChromiumProto.exe
```

Запуск:

```powershell
$exe = 'C:\Users\User01\PELIX\prototype\Pelix.ChromiumProto\bin\Release\net462\win-x64\Pelix.ChromiumProto.exe'
& $exe                                   # обычный профиль p-main, данные в %APPDATA%\PELIX-Chromium
& $exe --private                         # приватное окно (раздел удаляется после выхода)
& $exe --profile=p-second                # другой профиль
& $exe --url=https://example.com         # стартовый URL
& $exe --userdata=C:\temp\pelix-test     # изолированный каталог данных (для тестов)
& $exe --remote-debugging-port=9402      # CDP для автотестов/отладки
& $exe --no-restore                      # не восстанавливать сессию
```

Структура данных: `<userdata>\profiles.json`, `<userdata>\profiles\<id>\session.json`, `<userdata>\profiles\<id>\cef\{cache,userdata}`, `<userdata>\private-sessions\<guid>\` (удаляется), `<userdata>\logs\proto.log`, `<userdata>\logs\cef.log`.

## Автотесты

```powershell
cd C:\Users\User01\PELIX
& '.tools\node\node-v26.15.1-win-x64\node.exe' tests\prototype\proto-smoke.js
```

- 45 проверок, ~3,5–4 минуты; поднимают локальный HTTP-сервер и дважды перезапускают прототип (плюс профиль p-second и приватное окно).
- Требуют свободный рабочий стол (тест шлёт реальные клавиши через `SendInput` в окно прототипа: `tests\prototype\send-keys.ps1`); во время прогона окна прототипа появляются поверх других приложений.
- Переменные: `PELIX_DEBUG=1` — отладочный вывод хелперов; `PELIX_KEEP=1` — не удалять временный каталог.
- Хелперы: `kill-proto.ps1` (снять зависшие процессы прототипа), `count-procs.ps1`, `window-info.ps1`, `close-window.ps1`, `send-keys.ps1`.

Последний прогон: **45 passed, 0 failed** (2026-12-26). Замеры: `PERFORMANCE_BASELINE.md` (прототип: idle 493 мс до первого page-target, 7 процессов, 422 МБ Σ WS / 321 МБ private, 2,2 % ядра; 10 вкладок — 16 процессов, 1041 МБ Σ WS / 716 МБ private, 4,4 % ядра).

## Установщик (только для прототипа)

Отдельный скрипт, не затрагивающий `installer\pelix.iss` и `scripts\build-installer.ps1`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File prototype\build-installer.ps1 -SkipBuild
# → prototype\dist\installer\PELIX-ChromiumPrototype-Setup-0.1.0.exe
```

Inno Setup 7.1.1 (per-user, `PrivilegesRequired=lowest`) установлен в `.tools\InnoSetup` (не коммитится; официальный `innosetup-7.1.1-x64.exe` из GitHub-релиза `jrsoftware/issrc`, подпись Pyrsys B.V. действительна). Установщик ставит прототип в `%LOCALAPPDATA%\Programs\PELIX-ChromiumProto` с отдельным AppId, показывает предупреждение «это прототип, sandbox отключён», не создаёт автозапуск и при интерактивном удалении предлагает удалить только `%APPDATA%\PELIX-Chromium` (данные настоящего PELIX не трогает).

Собранный артефакт: `prototype\dist\installer\PELIX-ChromiumPrototype-Setup-0.1.0.exe` — **142,7 МБ**, SHA-256 `4eefa830cdf04a02886b4e0fef433c3895f9df60e78d1e84c086b67936162fe7`. Проверен автотестом:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tests\prototype\installer-smoke.ps1
# → installer smoke: 15 passed, 0 failed
```

Тест требует, чтобы прототип ещё не был установлен (иначе отказывается работать, чтобы не перезаписать чужую установку); выполняет тихую установку → проверку файлов и записи HKCU → запуск установленного exe с изолированным `--userdata` → проверку окна и субпроцессов CEF → штатное закрытие → тихое удаление → проверку очистки; контрольные суммы содержимого `%APPDATA%\PELIX` до и после совпадают.

## Файлы

| Файл | Назначение |
|---|---|
| `Pelix.ChromiumProto/Pelix.ChromiumProto.csproj` | проект net462 x64, CefSharp.WinForms 158.0.70, копирование `resources\**\*` |
| `Pelix.ChromiumProto/Program.cs` | разбор флагов, `CefSettings` (профильные `CachePath`/`RootCachePath`, приватный режим, логи, версии), `Cef.Shutdown()`, удаление приватного раздела |
| `Pelix.ChromiumProto/ProfileStore.cs` | `profiles.json`, `session.json` (атомарная запись tmp+rename/replace), каталоги профилей |
| `Pelix.ChromiumProto/PelixUi.cs` | цвета/меню в стиле PELIX, `PromptForm`, таблица `PelixShortcuts`, `PelixKeyboardHandler`, `PelixLifeSpanHandler` |
| `Pelix.ChromiumProto/MainForm.cs` | окно, панель вкладок, тулбар, омнибокс, вкладки, drag&drop, меню, профили, сессия, горячие клавиши |
| `Pelix.ChromiumProto/resources/` | `newtab.html`, официальный логотип PELIX (копии `pelix-logo*.png` из `assets/brand/`), иконка |
| `installer/pelix-proto.iss` | Inno Setup скрипт прототипа (per-user, отдельный AppId, предупреждение) |
| `../build-installer.ps1` | сборка установщика прототипа в `prototype\dist\installer\` |
| `../../tests/prototype/installer-smoke.ps1` | smoke установщика: тихая установка → запуск → закрытие → удаление (15 проверок) |
