# Аудит архитектуры PELIX и целевой архитектуры Chromium

Дата: 2026-12-26 · Базовая версия: PELIX 1.0.0 (Electron 45.8.2), коммит `eff1a84`
Статус миграции: **полный Chromium из исходников на этой машине не собран** (блокеры в §5). Проверочный прототип на CEF 158 собран и прошёл 45/45 автопроверок, для него же собран отдельный per-user установщик (15/15 проверок `installer-smoke.ps1`) — это временное доказательство, а не конечная архитектура (см. §4).

## 1. Что представляет собой текущий PELIX

PELIX 1.0.0 — браузер на Electron 45.8.2 (Chromium внутри Electron + Node.js в main-процессе). Код на JavaScript, без нативных зависимостей npm.

### 1.1 Объём кодовой базы (посчитано по коммиту `eff1a84`)

| Слой | Файлов | JS-файлов | Строк JS | Размер |
|---|---|---|---|---|
| `main/` (главный процесс, 36 модулей + `adblock/engine.js`, `adblock/lists.js`) | 38 | 38 | ~10 300 | 0,45 МБ |
| `preload/` (мосты chrome / internal / page / splash / accounts) | 5 | 5 | 426 | 0,02 МБ |
| `renderer/` (chrome, overlay, internal, shared, splash, accounts) | 44 | 22 | ~8 100 | 0,64 МБ |
| `helpers/` (2 C#-хелпера + 2 JS-обёртки) | 5 | 2 | — | 0,03 МБ |
| `locales/` (ru, en) | 2 | — | — | 0,14 МБ |
| `assets/` (brand 14, sounds 9, wallpapers 9) | 32 | — | — | 3,42 МБ |
| `tests/` (unit 6 файлов, E2E, helpers) | 16 | 9 | ~2 900 | 0,18 МБ |

Словари: `locales/ru.json` и `locales/en.json` — по **1256** ключей каждый (плоских ключей с точками; проверка паритета — `tests/unit/i18n.test.js`).

### 1.2 Процессная и оконная модель Electron

```
main process (Node.js, Electron 45.8.2 / Chromium 156.0.8078.159, Node 24.24.0)
 ├─ main.js            жизненный цикл, userData=%APPDATA%\PELIX, протоколы pelix:// и pelix-media://
 ├─ window-manager.js  окна, сессии, splash/accounts
 ├─ profile.js / profile-context.js  профили, настройки, история, закладки, пароли, сессии, фильтры
 ├─ controller.js + controller-ui.js + controller-actions.js  BaseWindow и композиция слоёв
 │   ├─ chromeView   (renderer/chrome, sandbox, contextIsolation, preload/chrome-preload.js)
 │   ├─ sideView     (renderer/chrome/side.html — боковая панель)
 │   ├─ overlayView  (renderer/overlay, прозрачный, preload/chrome-preload.js)
 │   ├─ tab views    (WebContentsView на вкладку; preload/page-preload.js; sandbox)
 │   └─ split view   (2 панели)
 ├─ internal pages   pelix://newtab|settings|downloads|history|bookmarks|monitor|blocked|error|passwords
 │                   (renderer/internal, preload/internal-preload.js, sandbox)
 ├─ splash/accounts  pelix://splash, pelix://accounts (свои окна, sandbox)
 ├─ tab-manager.js / tab.js  вкладки: сон, mute, pin, группы, workspace, split, окно/ошибка загрузки
 ├─ network.js + adblock/   webRequest-фильтр (EasyList/EasyPrivacy), cookies-политики, permissions, прокси
 ├─ downloads.js      очередь загрузок, пауза/возобновление, Defender (MpCmdRun), Zone.Identifier
 ├─ extensions.js     установка/загрузка распакованных расширений и CRX из CWS (clients2.google.com)
 ├─ passwords.js      vault: scrypt (N=32768,r=8,p=1) + AES-256-GCM
 ├─ services.js       перевод страниц (translate.googleapis.com), обновления (HTTPS-манифест + SHA-256), погода
 ├─ music.js          музыкальная панель: Media Session + DOM-управление Spotify/YouTube Music/VK/Яндекс
 ├─ game-mode.js      Game Mode, профили производительности, HUD (в overlay)
 ├─ performance.js    адаптивный движок: сон вкладок, memory guard
 ├─ system-monitor.js SystemMonitor + Pelix.SysHelper.exe (CPU/RAM/сеть/nvidia-smi)
 ├─ hotkeys.js        горячие клавиши (before-input-event на всех WebContents)
 └─ helpers           Pelix.SysHelper.exe, Pelix.GameWatcher.exe (Win32 foreground-window watcher, без инъекций)
```

Ключевые особенности, которые придётся воспроизводить в Chromium:

- **Кастомный chrome (HTML/CSS/JS)** занимает верхнюю полосу и боковую панель; контентные `WebContentsView` позиционируются под ним; overlay — отдельный прозрачный слой поверх всего окна.
- **Изоляция**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` для chrome/overlay/splash/accounts и внутренних страниц; контентные вкладки — `sandbox: true`, `webviewTag: false`, `webSecurity: true`.
- **Мост в main**: `ipcRenderer.invoke('pelix:call', method, payload)` из preload-скриптов; в `handleCall` проверяется `senderFrame === mainFrame` и роль webContents (ui / internal / page); для page-вкладок доступен только ограниченный набор методов `handlePage`.
- **Протоколы**: `pelix://` (UI и внутренние страницы, `safeJoin` против path traversal) и `pelix-media://` (пользовательские обои/звуки/курсоры, HTTP Range).
- **Хранение**: `%APPDATA%\PELIX\profiles.json`, `profiles\<id>\*.json` (атомарная запись tmp+rename в `main/store.js`), Chromium-разделы `Partitions\profile-<id>` и `private-<uuid>`.
- **Сеть**: один `session.webRequest`-слушатель; блок-лист URLhaus (локальный), фильтр-движок, cookies-политика; `ses.setPermissionRequestHandler/CheckHandler` с белым списком.
- **Нативные хелперы**: `Pelix.SysHelper.exe` (метрики), `Pelix.GameWatcher.exe` (опрос foreground-окна и watchlist), сборка через `csc.exe` .NET Framework 4.

### 1.3 Зависимость от Electron API по модулям

| Модуль main | Используемые API Electron | Примечание для переноса |
|---|---|---|
| `main.js` | `app`, `session`, `Menu`, `protocol` | жизненный цикл, протоколы, permissions, один экземпляр, `--e2e` |
| `controller.js` | `BaseWindow`, `WebContentsView`, `screen`, `shell` | композиция слоёв окна |
| `controller-ui.js` | `clipboard`, `shell`, `dialog` | меню, поповеры, буфер, открытие папок |
| `controller-actions.js` | `clipboard`, `nativeImage`, `Notification` | действия панели, скриншоты CDP, уведомления |
| `tab.js` | `WebContentsView`, `app` | вкладки, `setWindowOpenHandler`, `will-navigate`, `insertCSS`, `executeJavaScript` |
| `tab-manager.js` | — (через `tab.js`) | модель вкладок, группы, workspace, split |
| `profile.js`, `window-manager.js` | `session` | профили и сессии |
| `protocols.js` | `protocol` | `pelix://`, `pelix-media://` |
| `downloads.js` | `app`, `shell` | загрузки, открытие файлов/папок |
| `ipc.js`, `ipc-internal.js` | `ipcMain`, `shell`, `clipboard`, `dialog`, `Notification` | IPC-маршрутизация |
| `accounts.js`, `splash.js` | `BrowserWindow`, `ipcMain`, `screen` | окна выбора аккаунта и заставки |
| `services.js` | `app`, `shell` | перевод, обновления, погода |
| `system-monitor.js` | `app` | метрики + запуск `SysHelper.exe` |
| `music.js` | — (`ses.fetch`, `wc.executeJavaScript` через контроллер) | музыкальная панель |
| `game-mode.js`, `hotkeys.js`, `performance.js` | — | логика на JS; взаимодействуют с окнами/вкладками |
| `preload/*.js` | `contextBridge`, `ipcRenderer`, `webFrame` | 5 мостов (426 строк) |

Вывод: ~80% кода — обычный JS/HTML/CSS (рендерер, логика сервисов, локали, стили). Electron-специфичны композиция окна, вкладки (`WebContentsView`), IPC-мосты, протоколы, `webRequest`-сеть, `session.extensions` и permissions.

## 2. Целевая архитектура: полный Chromium (не Electron)

Под «полным Chromium» понимается собственная сборка из исходников `chromium/src` (ветка milestone 159) с собственным browser layer и оболочкой на C++/Views/WebUI. CEF в конечную поставку не входит (см. §4).

### 2.1 Принцип

- **Движок**: `//content` (многопроцессный Chromium: browser, network service, GPU, renderer, utility; sandbox и site isolation штатные).
- **Browser layer**: собственный код в `//pelix/browser` (или патч `//chrome/browser`), использующий `content::BrowserContext`, `WebContents`, `views::Widget`/`BrowserFrame`, `TabStripModel`-подобную модель вкладок, `Profile`-подобные контексты.
- **UI**: существующие HTML/CSS/JS из `renderer/` переиспользуются как **WebUI** (`WebUIController` + `WebUIConfig`, схема `chrome://pelix/…` или `pelix://`), получая данные через **Mojo**-интерфейсы вместо `window.pelixChrome`/`window.pelix`. Это сохраняет бренд и дизайн PELIX без переписывания вёрстки.
- **Мост для веб-страниц** (аналог `preload/page-preload.js`): изолированный мир (isolated world) + `RenderFrameObserver`/content script, либо расширение с `content_scripts`; доступ к Media Session, формам, уведомлениям — через узкий Mojo-интерфейс.
- **Сеть**: network service; блокировка рекламы — `URLLoaderRequestInterceptor`/`URLLoaderThrottle` в browser-слое (без ограничений MV3 DNR), cookies-политика — через `CookieSettings`/`CookieManager`; permissions — `PermissionManager`/`ContentSetting`.
- **Расширения**: штатный слой `//extensions` (полная поддержка Chrome Extensions, включая CWS и CRX-подписи) — заметное улучшение относительно Electron.
- **Хелперы**: `Pelix.SysHelper.exe` / `Pelix.GameWatcher.exe` остаются внешними процессами того же формата; запускаются browser-процессом через `base::LaunchProcess` и завершаются вместе с ним.
- **Локализация**: `locales/ru.json`, `locales/en.json` отдаются WebUI; строки C++-стороны — через тот же словарь (или `.grd`/ICU только для нативных диалогов ОС), не зашивать в HTML/JS (правило AGENTS.md).

### 2.2 Сопоставление компонентов PELIX → Chromium

| Возможность PELIX | В Electron сейчас | В полном Chromium |
|---|---|---|
| Окно без системной рамки + кастомные кнопки | `BaseWindow` + HTML chrome | `views::Widget` (frameless) + WebUI chrome-панель в `WebContents`, либо `BrowserView`/`WebContentsView`-подобная компоновка; обработка `WM_NCHITTEST`/`WM_GETMINMAXINFO` в `HWNDMessageHandler`/кастомном фрейме |
| Вкладки, pin, duplicate, drag, sleep, mute, группы, workspace, split view | `TabManager` на JS + `WebContentsView` | C++ `PelixTabStripModel` + `WebContents` на вкладку; ленивое создание/уничтожение; `WebContents::Freeze`/`Discard`; split — два `WebContents` в `views::BoxLayout`/кастомном контейнере |
| Адресная строка / омнибокс | HTML chrome | WebUI chrome + C++ провайдеры (URL/поиск/история) |
| Внутренние страницы `pelix://…` | `protocol.handle` + HTML | `WebUIConfig` (`chrome://pelix/…`) или собственный `URLLoaderFactory` для `pelix://`; WebUI message handlers → Mojo |
| Пользовательские обои/звуки/курсоры `pelix-media://` | `protocol.handle` с Range | `CustomSchemeHandler` в browser-слое (Range, MIME) |
| Профили | `profiles.json` + `Partitions\profile-<id>` | `ProfileManager`-подобный менеджер + `BrowserContext` на профиль (`StoragePartitionConfig`), отдельные `NetworkContext`/cookies |
| Приватные окна | `persist:private-<uuid>` / in-memory | `OffTheRecord` `BrowserContext` (in-memory) + одноразовый `StoragePartition` при необходимости |
| Сеть, adblock, cookies-политика | `session.webRequest` | `URLLoaderThrottle`/`URLLoaderRequestInterceptor`; движок EasyList — портировать или встроить `components/adblock`-подобный модуль; cookies — `CookieManager`/`ContentSettings` |
| Разрешения сайтов | `setPermissionRequestHandler` | `PermissionManager` + `ContentSetting` + кастомный диалог в overlay WebUI |
| Пароли | `passwords.js` (scrypt+AES-256-GCM) | Тот же алгоритм в C++ (BoringSSL/OpenSSL) или WebCrypto в trusted WebUI; хранилище `passwords.json` (зашифровано) + автозаполнение через `autofill`/изолированный мир |
| Загрузки | `will-download`, `DownloadItem` | `download::DownloadManager`/`DownloadItem`; Defender-проверка и Zone.Identifier — в `PelixDownloadObserver` |
| Расширения | `session.extensions.loadExtension` | `//extensions` (полная платформа; CRX-подписи проверяются движком) |
| Уведомления сайтов | перехват `Notification` в `page-preload.js` | `PlatformNotificationService`/`NotificationService` + `NotificationDisplayService`; разрешения через `PermissionManager` |
| Музыкальная панель | `music.js`: Media Session + `executeJavaScript` в вкладке | `MediaSessionService`/`MediaSessionImpl` (нативные метаданные) + при необходимости изолированный скрипт управления сервисом |
| Game Mode / HUD | `game-mode.js` + `GameWatcher.exe` + overlay | browser-слой: `PelixGameModeService` (Win32/`base::win`), HUD — WebUI/views поверх окна браузера; поверх чужих игр не рисуется (как и раньше) |
| System Monitor | `SysHelper.exe` | без изменений; опрос из browser-слоя, отдача в WebUI по Mojo |
| Перевод | `translate.googleapis.com` + DOM-скрипты | `TranslateManager`-подобный сервис + изолированный скрипт; тот же публичный endpoint |
| PiP | `video.requestPictureInPicture()` | штатный `PictureInPictureController` |
| Скриншот всей страницы | CDP `Page.captureScreenshot` | тот же CDP через `DevToolsAgentHost` или `PageContentCapture` |
| Сессии/бэкапы | `session-store.js`, `session.json` | тот же формат JSON + восстановление вкладок через C++ `PelixSessionService` |
| Обновления | HTTPS-манифест + SHA-256 | `update_client`-подобный клиент или собственный (подпись манифеста — см. `SECURITY_AUDIT.md`) |
| Темы/обои/звуки/курсоры/анимации/библиотеки/сайдбар/раскладка/панель кнопок | JS/CSS в `renderer/` | без изменений в WebUI; хранение в `settings.json` профиля |
| Горячие клавиши | `before-input-event` | `views::FocusManager`/`accelerator` + `PreHandleKeyboardEvent` в WebContents; переназначение — таблица в профиле |
| Настройки/история/закладки/монитор/пароли/блокировки | HTML internal pages | WebUI (`chrome://pelix/...`) с Mojo |
| Локализация | `locales/*.json` | те же JSON для WebUI; нативные строки — из них же |
| Установщик per-user | Inno Setup | тот же Inno Setup (per-user, `PrivilegesRequired=lowest`) |

### 2.3 Ключевые архитектурные решения

1. **Переиспользовать `renderer/` как WebUI, а не переписывать интерфейс.** Это главный способ сохранить бренд/дизайн и все 1256×2 ключей локализации.
2. **IPC → Mojo.** Каждый метод `window.pelixChrome` / `window.pelix` получает Mojo-интерфейс (`pelix.mojom.*`); валидация аргументов — в C++ (не доверять WebUI-строке), проверка `content::RenderFrameHost`/origin для каждого вызова.
3. **Сетевой слой — в browser-процессе, не в расширении.** Это даёт полный контроль над блокировкой (EasyList/EasyPrivacy), cookies-политиками и URLhaus без ограничений MV3.
4. **Профили — через `BrowserContext`/`StoragePartition`**, а не через «сессии Electron». Формат `profiles.json` и `session.json` сохраняется, чтобы пользовательские данные пережили миграцию.
5. **Sandbox включён везде**, где это возможно; WebUI chrome/overlay запускаются в привилегированном процессе с проверкой origin; контентные вкладки — в песочнице.
6. **Никакой телеметрии**: сеть только к адресам из `docs/NETWORK.md` + `SECURITY_AUDIT.md` §4.

## 3. Пин версии Chromium и лицензии

Данные получены 2026-12-26 с `chromiumdash.appspot.com` и `googlechromelabs.github.io/chrome-for-testing`:

| Параметр | Значение |
|---|---|
| Канал | Stable (Windows) |
| Версия для пина | **159.0.8154.113** |
| Chromium branch position | 1739869 (milestone 159) |
| Chromium commit (хеш из chromiumdash) | `d5259508ce2741a8a95a777bc5322901f84ffbf2` |
| V8 commit | `ac27cdef9f6b34eb0df0842974001cc4fcca4dbc` |
| Локально установленный Chrome | 159.0.8154.113 (`C:\Program Files\Google\Chrome\Application\chrome.exe`) |
| CEF, доступный для прототипа | `r158.0.7+g8900448+chromium-158.0.8127.108` (CefSharp.WinForms 158.0.70 → chromiumembeddedframework.runtime.win-x64 158.0.7) |
| Зазор CEF до пина | 1 milestone (158 vs 159) — прототип нельзя считать финальной сборкой |

> Примечание: в ходе исследования каналов 2026-12-26 Stable на Windows отдаёт 159.0.8154.113; Beta/Dev содержат более новые сборки (160.x/161.x/162.x). Для production-сборки фиксируется тег `159.0.8154.113`; перед релизом его нужно перепроверить и при необходимости поднять до актуального stable с повторным аудитом CVE.

### Лицензии

| Компонент | Лицензия | Использование |
|---|---|---|
| Chromium (`chromium/src`) | BSD-3-Clause + third-party (см. `LICENSE`/`third_party` в исходниках) | целевой движок |
| CEF (Chromium Embedded Framework) | BSD-3-Clause | только прототип |
| CefSharp / CefSharp.WinForms 158.0.70 | BSD-3-Clause | только прототип |
| .NET Framework 4.6.2 / .NET 8 SDK | проприетарная лицензия Microsoft (.NET Framework), MIT (.NET 8) | сборка/рантайм прототипа |
| Electron 45.8.2 | MIT | текущий PELIX 1.0.0 |
| Node.js 26.15.1 | MIT | тесты/тулинг |
| Inno Setup | бесплатная лицензия Inno Setup | установщик (per-user) |
| EasyList / EasyPrivacy | LGPL-3.0 / GPL-3.0 / CC BY-SA 3.0 (см. `docs/TECH_RESEARCH.md`) | данные фильтров |
| URLhaus hostfile (abuse.ch) | публичные данные abuse.ch | локальный блок-лист |
| Open-Meteo API | CC BY 4.0 | виджет погоды |
| `translate.googleapis.com` | публичный неофициальный endpoint | перевод по кнопке |

Widevine/DRM в поставку не входит; H.264/AAC/MP3 в Chromium/CEF зависят от сборочных флагов (`proprietary_codecs`/`ffmpeg_branding`) и должны быть проверены для финальной сборки. Для CEF-прототипа кодеки не проверялись отдельно.

## 4. CEF-прототип: что это, что доказано, чего нет

Путь: `prototype/Pelix.ChromiumProto/` (C# WinForms, net462, x64, CefSharp.WinForms 158.0.70). Выход: `prototype/Pelix.ChromiumProto/bin/Release/net462/win-x64/`.

### 4.1 Почему CEF, а не полный Chromium

Полная сборка Chromium требует MSVC/Windows SDK, `depot_tools`, десятков гигабайт и многих часов; на этой машине нет MSVC/Windows SDK и прав администратора (см. §5). CEF — официально распространяемая сборка Chromium с BSD-лицензией, которая позволяет **проверить на реальном Chromium-движке** ключевые механики, не собирая `chromium/src`. Прототип **не является** конечной архитектурой и не должен подменять полноценный Chromium в поставке.

### 4.2 Что реализовано в прототипе

- Собственное Windows-окно (WinForms, без системной рамки, тёмно-красная тема PELIX, кастомные кнопки окна, `WM_NCHITTEST`/`WM_GETMINMAXINFO`), верхняя панель вкладок и тулбар с омнибоксом (нативный `TextBox` с cue banner), навигация, перезагрузка, чип профиля, меню.
- Вкладки: создание/закрытие/переключение (Ctrl+T, Ctrl+W, Ctrl+Tab/Ctrl+Shift+Tab, Ctrl+1..9), закрепление, дублирование, перетаскивание, закрытие остальных; `window.open` открывает новую вкладку PELIX, а не отдельное окно.
- Навигация: URL/поиск в Google, `Ctrl+L`, `F5`/`Ctrl+R`, Alt+←/→, HTTPS.
- Локальная стартовая страница `resources/newtab.html` с официальным логотипом PELIX.
- Профили: `profiles.json`, отдельный Chromium-раздел на профиль (`%APPDATA%\PELIX-Chromium\profiles\<id>\cef\…`), переключение профиля перезапуском процесса с `--profile=<id>`, создание профиля, изоляция cookies/localStorage.
- Сессия: `session.json` (вкладки, активная, bounds, maximized) с атомарной записью, восстановление, ленивое создание фоновых вкладок.
- Приватный режим (`--private`): инкогнито-контекст, одноразовый раздел, удаляемый после выхода; нет записи сессии.
- Логи: `<userdata>\logs\proto.log` (события приложения), `cef.log`.
- Завершение: `Cef.Shutdown()`, код возврата 0, отсутствие оставшихся `CefSharp.BrowserSubprocess`.

### 4.3 Чего в прототипе нет (честно)

- Нет всего HTML-интерфейса PELIX (`renderer/`), а значит нет: настроек, истории, закладок, загрузок, паролей, расширений, блокировщика, музыки, Game Mode/HUD, монитора, переводчика, PiP-кнопок, тем/обоев/звуков/курсоров/анимаций, сайдбара, split view, групп/workspace, кастомизации панели, локализации (тексты прототипа захардкожены по-русски — для прототипа допустимо, но не по правилам AGENTS.md для продукта).
- Inno Setup-установщик прототипа собран отдельно (`prototype\dist\installer\PELIX-ChromiumPrototype-Setup-0.1.0.exe`, 142,7 МБ, SHA-256 `4eefa830cdf04a02886b4e0fef433c3895f9df60e78d1e84c086b67936162fe7`; per-user, отдельный AppId, ставит только прототип в `%LOCALAPPDATA%\Programs\PELIX-ChromiumProto`) и проверен `tests\prototype\installer-smoke.ps1` — 15/15 PASS: тихая установка → запись HKCU → запуск установленного exe → окно 1280×800 → штатное закрытие (код 0) без процессов-сирот → тихое удаление → каталог и запись HKCU удалены; содержимое `%APPDATA%\PELIX` до/после не изменилось. Старый `installer\pelix.iss` не изменялся.
- Chromium в прототипе — 158.0.8127.108, а не пин 159.0.8154.113.

### 4.4 Доказанные механики (45/45 проверок `tests/prototype/proto-smoke.js`)

Запуск в собственном окне; загрузка новой вкладки; омнибокс; HTTPS; вкладки и фоновая жизнь; `window.open` → вкладка; cookies + localStorage; GPU (CDP `SystemInfo.getInfo`: `NVIDIA GeForce GTX 950`); `session.json`; чистое завершение без процессов-сирот; восстановление сессии; ленивая фоновая вкладка; сохранение cookie/localStorage после перезапуска; границы окна; изоляция второго профиля; удаление приватного раздела; отсутствие исключений.

## 5. Блокеры полной сборки Chromium на этой машине

| Требование | Есть на машине | Комментарий |
|---|---|---|
| MSVC 2022 (Build Tools) + Windows SDK 10.0.20348+ | **нет** | обязательны для `gn`/`ninja`/clang-cl |
| `depot_tools` (git, python3, gclient, gn, autoninja) | **нет** | `gclient` можно поставить из GitHub, но без MSVC/SDK сборка невозможна |
| Права администратора | **нет** | установка VS Build Tools обычно требует прав/перезагрузки |
| RAM | 32 ГБ | минимум для Chromium ~8–16 ГБ, рекомендуется 32+; линковка на 4 ядрах/32 ГБ — часы и риск OOM |
| Диск | C: 112 ГБ свободно, D: 217 ГБ | исходники+`out` ~40–100+ ГБ; лучше на D: |
| Время | — | `gclient sync` + `autoninja chrome`: по оценке 6–12+ часов на 4 ядрах |
| Inno Setup 7.1.1 | **есть** (`.tools\InnoSetup`, установлен per-user в этой сессии) | использован для установщика прототипа; для релиза Chromium-сборки годится тот же |

Что нужно сделать на подходящем хосте (Windows 10/11 x64, 16+ ядер, 64 ГБ RAM, 300+ ГБ SSD, права администратора):

```powershell
# 1. VS 2022 Build Tools: "Desktop development with C++" + Windows 11 SDK (10.0.26100+)
# 2. depot_tools в PATH, затем:
mkdir D:\chromium && cd D:\chromium
fetch --nohooks chromium
cd src
git fetch --tags
git checkout 159.0.8154.113   # пин; проверить наличие тега и соответствие branch position 1739869
gclient sync --with_branch_heads --with_tags -D
build\install-build-deps.bat  # не нужно для Windows, пропустить
gn gen out\Release --args="is_official_build=true is_debug=false symbol_level=0 enable_nacl=false blink_symbol_level=0 v8_symbol_level=0 chrome_pgo_phase=0 use_thin_lto=false"
autoninja -C out\Release chrome
```

После этого — интеграция `//pelix/browser` и WebUI (`//pelix/webui`) в дерево Chromium, `gn gen` с `enable_pelix=true`, сборка `chrome.exe` → переименование в `PELIX.exe` (или `pelix.exe`), упаковка per-user Inno Setup. Точный порядок работ — `MIGRATION_PLAN.md`.

## 6. Выводы

**Артефакт прототипа:** `bin\Release\net462\win-x64\Pelix.ChromiumProto.exe` (454,9 МБ, 251 файл) и установщик `prototype\dist\installer\PELIX-ChromiumPrototype-Setup-0.1.0.exe` (142,7 МБ, SHA-256 `4eefa830cdf04a02886b4e0fef433c3895f9df60e78d1e84c086b67936162fe7`); оба — только проверочный стенд, не релиз.

1. Текущий PELIX — компактный (~19 тыс. строк JS) Electron-браузер с развитой функциональностью; основные активы для миграции — `renderer/`, `locales/`, бизнес-логика сервисов и формат данных.
2. Полный Chromium даст штатные sandbox/site isolation, полную платформу расширений, нативный контроль сети и предсказуемый процессный модель; цена — C++ browser layer, Mojo-мосты, порт блокировщика/сети и сборка на мощном хосте.
3. На этой машине полный Chromium не собирается по объективным причинам (§5); требование §17 ТЗ выполнено в части «задокументировать действия» и «проверить работоспособность на верифицированном артефакте»: прототип на CEF 158.0.7 (официальный бинарник CEF, происхождение — NuGet `chromiumembeddedframework.runtime.win-x64` 158.0.7) собран, запущен и проверен 45 автопроверками.
4. Прототип не является конечным продуктом: он не содержит оригинального интерфейса и большинства функций, его Chromium на milestone отстаёт от пина 159.0.8154.113, а CEF не должен попасть в production без отдельного решения.
