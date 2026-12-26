# План миграции PELIX с Electron 45.8.2 на полный Chromium 159

Дата: 2026-12-26 · База: `eff1a84` (PELIX 1.0.0, Electron 45.8.2 / Chromium 156.0.8078.159) · Целевой движок: **Chromium 159.0.8154.113** (пин, см. `CHROMIUM_ARCHITECTURE_AUDIT.md` §3).

> **Текущий статус (честно):** полный Chromium на этой машине **не собран** — нет MSVC/Windows SDK и прав администратора; 4 ядра/32 ГБ делают сборку непрактичной (блокеры и команды — `CHROMIUM_ARCHITECTURE_AUDIT.md` §5). Вместо этого собран и проверен **проверочный прототип на CEF 158.0.7** (`prototype/Pelix.ChromiumProto`, 45/45 автопроверок), доказавший базовые механики Chromium-оболочки; для него же per-user установлен Inno Setup 7.1.1 и собран отдельный установщик-прототип. Прототип **не является** конечной архитектурой и не должен поставляться (sandbox отключён CefSharp, нет интерфейса/функций PELIX). Этот документ — план достижения цели на подходящем хосте.

## 1. Принципы миграции

1. **Не менять бренд, дизайн и функции.** Пользовательский интерфейс PELIX (`renderer/`), локали (`locales/*.json`), формат данных и поведение сохраняются. Меняется «движок» и мосты к нему.
2. **Переиспользовать максимум существующего кода.** `renderer/**` (44 файла, ~8 100 строк JS), `locales/ru|en.json` (по 1256 ключей), логика сервисов и форматы JSON остаются; переписывается только Electron-специфичный слой (окно, вкладки, IPC, сеть, протоколы, permissions, расширения, загрузки).
3. **Никаких фиктивных заглушек и потерянных функций.** Каждая строка `CURRENT_FEATURES_INVENTORY.md` получает судьбу: перенесено / перенесено иначе / сознательное ограничение (с записью в `docs/LIMITATIONS.md`).
4. **Безопасность по умолчанию:** sandbox, site isolation, проверка origin для каждого Mojo-вызова, подписанные обновления, никакой телеметрии.
5. **Атомарные JSON-записи** (tmp+rename) и хранение только в `%APPDATA%\PELIX\` (как в baseline).
6. **Локализация:** все строки UI — из `locales/*.json`; строки C++-слоя — из того же словаря (или только системные диалоги ОС).
7. **Поэтапные коммиты и проверки:** после каждого этапа — сборка, тесты, обновление `TASKS.md`/`docs/HANDOFF.md`, замеры из `tests/perf/bench.js`.

## 2. Этапы

### Этап 0. Аудит и базовая линия — ВЫПОЛНЕНО в этой сессии

- Инвентаризация возможностей (`CURRENT_FEATURES_INVENTORY.md`), аудит архитектуры (`CHROMIUM_ARCHITECTURE_AUDIT.md`), безопасности (`SECURITY_AUDIT.md`), рисков (`MIGRATION_RISKS.md`).
- Пины версий и лицензии (`CHROMIUM_ARCHITECTURE_AUDIT.md` §3): Chromium 159.0.8154.113 / branch position 1739869 / `d5259508ce2741a8a95a777bc5322901f84ffbf2`.
- Замеры базлайна (`PERFORMANCE_BASELINE.md`): Electron 45.8.2 vs CEF-прототип vs Chrome 159; дорожная карта (`PERFORMANCE_ROADMAP.md`).
- Проверка baseline: `node --test tests\unit\` → 64/64; `node tests\e2e.js` → 28/28.
- Проверочный прототип CEF 158 (механики Chromium-оболочки): 45/45 (`tests/prototype/proto-smoke.js`).
- Коммиты: `eff1a84` (baseline), `bb207ab` (прототип + 45-проверочный smoke), далее — документы/замеры/обновления (см. `git log`, финальный отчёт).

**Ограничение этапа:** полный Chromium не собран; прототип CEF не содержит UI/функций PELIX и не является релизом.

### Этап 1. Сборочная инфраструктура на целевом хосте

Цель: воспроизводимая сборка Chromium 159.0.8154.113 и установщика.

1. Хост: Windows 10/11 x64, ≥ 16 ядер, 64 ГБ RAM, 300+ ГБ SSD (D:), права администратора.
2. Установить VS 2022 Build Tools («Desktop development with C++», Windows 11 SDK 10.0.26100+), `depot_tools`, Git, Python 3 (из `depot_tools`), Inno Setup 7.x (для установщика).
3. `fetch --nohooks chromium`, `git checkout 159.0.8154.113` (сверить с branch position 1739869), `gclient sync --with_branch_heads --with_tags -D`.
4. `gn gen out\Release --args="is_official_build=true is_debug=false symbol_level=0 enable_nacl=false blink_symbol_level=0 v8_symbol_level=0 chrome_pgo_phase=0 use_thin_lto=false"`; `autoninja -C out\Release chrome`.
5. Собрать «пустой» Chromium 159 и прогнать `tests/perf/bench.js` (Chrome 159 из `out\Release`) — зафиксировать эталон (цели: idle private ≤ 450 МБ, CPU ≤ 0,5 %, startup ≤ Chrome + 150 мс).
6. Добавить в дерево каталог `//pelix/` (см. §3) и флаг `enable_pelix`; настроить CI-сборку и хранение патча в виде серии коммитов.

**Выход:** собирается `out\Release\chrome.exe` из пина 159; есть бенчмарк-эталон; `//pelix/` компилируется в дереве (пока пустой каркас).

### Этап 2. Каркас браузера: окно, WebUI chrome, вкладки, профили

1. **Browser layer (`//pelix/browser`)**:
   - `PelixBrowserProcess`: точка входа `chrome.exe`-аналога (переименовать в `PELIX.exe` на упаковке), `ContentMain`, single-instance, `userData=%APPDATA%\PELIX`, логи.
   - `PelixBrowserWindow` (`views::Widget`, frameless): кастомные кнопки окна, `WM_NCHITTEST`/`WM_GETMINMAXINFO`, восстановление bounds, DPI.
   - `PelixTabStripModel` + `PelixWebContentsDelegate`: создание/закрытие/переключение/закрепление/дублирование/перетаскивание/split; ленивое создание `WebContents`, `Freeze`/`Discard`; `AddNewContents` для `window.open` → новая вкладка.
   - `PelixProfileManager`: `profiles.json`, `BrowserContext` на профиль (`StoragePartitionConfig`), `OffTheRecord` для приватных окон, удаление одноразового раздела.
   - `PelixSessionService`: `session.json` (тот же формат), атомарная запись, восстановление, бэкапы (5 мин, 12 копий).
2. **WebUI (`//pelix/webui`)**:
   - `PelixChromeUI` (`WebUIController` + `WebUIConfig`, `chrome://pelix/chrome`), `PelixSideUI`, `PelixOverlayUI` (ленивый), внутренние страницы `chrome://pelix/newtab|settings|downloads|history|bookmarks|monitor|passwords|blocked|error`, `chrome://pelix/splash|accounts`.
   - Переиспользовать `renderer/**` как есть (пути/ресурсы через `pelix://` или `chrome://pelix/`); заменить `window.pelixChrome`/`window.pelix` на Mojo-биндинги (см. §3).
   - CSP `default-src 'none'`, скрипты только с доверенных источников; origin-проверка.
3. **Навигация/омнибокс**: `PelixOmniboxProvider` (URL, поиск с выбранной ПС, префиксы `!g !y !b !d`, история/закладки/подсказки), кнопки, зум, индикаторы безопасности.
4. **Горячие клавиши**: `views::Accelerator`/`PreHandleKeyboardEvent`, таблица из профиля, переназначение/конфликты/сброс.

**Выход:** запускается PELIX-окно с оригинальным chrome (renderer/chrome), открываются сайты, работают вкладки (создание/закрытие/переключение/pin/duplicate/drag/window.open), профили (создание/переключение/изоляция), приватные окна, сессия/восстановление; E2E-сценарии из `tests/e2e.js` (адаптированные) проходят на сборке Chromium 159; `tests/perf/bench.js` снят (цель: idle private ≤ 550 МБ, CPU ≤ 1 %).

### Этап 3. Сеть, приватность, permissions

1. `//pelix/net`: `URLLoaderRequestInterceptor`/`URLLoaderThrottle`:
   - локальный URLhaus-блок-лист + страница блокировки;
   - порт движка EasyList/EasyPrivacy (`main/adblock/engine.js`, `lists.js`): исключения `@@`, типы ресурсов, third-party, доменные ограничения; косметика — через изолированный мир/CSS-инъекцию;
   - cookies-политики (все / сторонние / все) через `CookieManager`/`CookieSettings` или заголовки;
   - прокси (ручной/PAC) из настроек профиля.
2. `PelixPermissionManager`: запрос через WebUI overlay, `AUTO_ALLOW`/`AUTO_DENY`, хранение по origin, страница настроек разрешений.
3. Уведомления: `PlatformNotificationService`/`NotificationDisplayService`, разрешения, глобальный выключатель, silent-режим в Game Mode.
4. Кэш/обновление списков `easylist.to`, статистика блокировок, белый список/выключатель.

**Выход:** реклама/трекеры блокируются как в baseline (набор тестовых страниц и реальные сайты), cookies-политики и разрешения работают, URLhaus локально блокирует, сеть не выходит за пределы `docs/NETWORK.md`; замер: +≤ 60 МБ private на профиль, задержка блокировки ≤ 5 мс/запрос (ориентир).

### Этап 4. Сервисы и функции (по одному модулю, с тестами)

| Модуль | Что делать | Проверка |
|---|---|---|
| Загрузки | `download::DownloadManager` + `PelixDownloadObserver`: очередь, пауза/возобновление/отмена/повтор, история, папка; Defender `MpCmdRun.exe`, Zone.Identifier; страница `chrome://pelix/downloads` | E2E страницы загрузок; ручная загрузка большого файла |
| Пароли | Vault scrypt+AES-256-GCM (BoringSSL) или WebCrypto в trusted WebUI; автозаполнение через изолированный мир/autofill; мастер-пароль, авто-блокировка, модалки overlay | unit-тесты формата vault (совместимость с `passwords.json`), E2E страницы |
| Расширения | `//extensions` + `chrome://extensions`-подобная страница/панель PELIX; установка папки/CRX/CWS, включение/отключение/удаление/обновление, разрешения; приватные окна с разрешёнными расширениями | ручная установка 2–3 расширений из CWS и распакованного |
| Музыка | `MediaSessionService`/`MediaSessionImpl` (метаданные, play/pause/next/prev/seek/volume), адаптеры сервисов — изолированный скрипт; панель в newtab и chrome | unit-тесты адаптеров; ручная проверка VK/Spotify/YouTube Music/Яндекс |
| Перевод | `PelixTranslateService` (`translate.googleapis.com`), изолированный скрипт применения/восстановления | ручная проверка страницы и выделения |
| PiP | штатный `PictureInPictureController` | ручная проверка на видео |
| Скриншоты | CDP/`PageContentCapture`, сохранение в папку | ручная проверка длинной страницы |
| Game Mode | `PelixGameModeService` + `Pelix.GameWatcher.exe` (без изменений), HUD в overlay WebUI, пауза обоев/анимаций | ручная проверка с реальной игрой; unit на состояние |
| Монитор | `PelixSystemMonitor` + `Pelix.SysHelper.exe`; `chrome://pelix/monitor`, кольца на newtab | E2E/живые данные |
| Обновления | `PelixUpdateClient` (HTTPS, **подписанный** манифест + SHA-256, changelog, «позже») | unit + ручная проверка с тестовым фидом |
| Очистка данных | `BrowsingDataRemover` + очистка JSON по категориям/периоду | E2E настроек |
| Внутренние страницы | history, bookmarks, settings (темы, обои, звуки, курсоры, библиотеки, раскладка, панель кнопок, новая вкладка) | E2E из baseline |

**Выход:** все 1256×2 ключей локализации используются; `CURRENT_FEATURES_INVENTORY.md` не содержит неперенесённых пунктов, кроме сознательных ограничений; E2E и ручной чек-лист пройдены.

### Этап 5. Миграция пользовательских данных

1. **JSON-файлы** (`profiles.json`, `profiles\<id>\settings.json`, `bookmarks.json`, `history.json`, `downloads.json`, `passwords.json`, `session.json`, `blocklist.json`, фильтры, `media/`, `backups/`) — читаются напрямую из `%APPDATA%\PELIX\` (тот же формат). Проверить обратную совместимость на копии реального профиля (не на оригинале!).
2. **Cookies/localStorage/IndexedDB** из Electron-разделов `Partitions\profile-<id>`: инструмент миграции `pelix-migrate-storage` (на базе CDP: экспорт `Storage.getCookies`/`DOMStorage` из legacy-приложения 45.8.2 → импорт в Chromium 159), с резервной копией и отчётом. Если перенос конкретного хранилища невозможен — честно записать в `LIMITATIONS`, не удаляя исходные данные.
3. Первый запуск Chromium-версии: обнаружить `%APPDATA%\PELIX\profiles.json`, предложить перенос, создать резервную копию, не изменять legacy-каталог деструктивно.
4. Обновить `docs/PRIVACY.md`/`NETWORK.md` при изменении путей.

**Выход:** тестовый профиль (копия реального) открывается в Chromium-сборке: настройки, закладки, история, пароли (разблокировка vault), сессия; cookies/locals перенесены или задокументированы.

### Этап 6. Производительность, безопасность, качество

1. `PERFORMANCE_ROADMAP.md`: P1–P3, цели v1/v2; добавить в `bench.js` `T_interactive`, 20 вкладок, 1 час простоя, замер с блокировщиком/живыми обоями.
2. `SECURITY_AUDIT.md` §6: sandbox, Mojo-валидация, `//extensions`, подписанный манифест, асинхронный KDF, регламент CVE.
3. Портировать/адаптировать тесты: `tests/unit/*` (логика, которая остаётся JS/WebUI), `tests/e2e.js` → E2E на сборке Chromium (CDP), новые browser-unittests/gtests для C++ слоя.
4. Ручной чек-лист из `MIGRATION_RISKS.md` §3.

**Выход:** цели `PERFORMANCE_ROADMAP.md` v1 достигнуты; критичных находок безопасности нет; E2E зелёные на релизной сборке.

### Этап 7. Упаковка, установщик, релиз

1. `out\Release` → `PELIX-win64` (переименование `chrome.exe` → `PELIX.exe`, `chrome.dll` → `pelix.dll` или оставить как есть по решению; проверить работоспособность).
2. Установщик Inno Setup per-user (`PrivilegesRequired=lowest`, `{localappdata}\Programs\PELIX`, без автозапуска, опция удаления данных пользователя) — по образцу `installer/pelix.iss`, но для Chromium-сборки; подписать Authenticode.
3. Проверка «тихая установка → запуск → удаление» на чистой машине; обновление поверх предыдущей версии с сохранением данных.
4. Обновить README/INSTALL/QA-REPORT/HANDOFF, зафиксировать SHA-256 артефактов и коммит.

**Выход:** установщик и портативная сборка Chromium-версии PELIX, прошедшие приёмку.

## 3. Технический дизайн интеграции

### 3.1 Структура в дереве Chromium

```
chromium/src/
├─ chrome/…                      (минимальные хуки: запуск PelixMain вместо ChromeMain, регистрация //pelix)
├─ pelix/
│  ├─ browser/                   PelixBrowserProcess, окно, вкладки, профили, сессии, сеть, сервисы
│  │  ├─ ui/                     PelixBrowserWindow, PelixBrowserView, WebUI-хост, overlay
│  │  ├─ tabs/                   PelixTabStripModel, PelixWebContentsDelegate
│  │  ├─ profiles/               PelixProfileManager, StoragePartition
│  │  ├─ net/                    PelixURLLoaderThrottle, adblock-движок, cookies-политики, URLhaus
│  │  ├─ services/               загрузки, пароли, музыка, перевод, монитор, game mode, обновления
│  │  └─ webui/                  PelixChromeUI, PelixSettingsUI, … (WebUIController/WebUIConfig)
│  ├─ common/                    Mojo-интерфейсы (pelix.mojom.*), общие типы
│  ├─ renderer/                  content script / isolated world для страниц (аналог page-preload.js)
│  ├─ resources/                 renderer/**, locales/**, assets/** (из этого репозитория)
│  └─ tools/                     миграция данных, упаковка, установщик
└─ out/Release/
```

Патч к `chromium/src` — минимальный: хуки в `chrome/app`/`chrome/browser` для точки входа и регистрации `//pelix`, `BUILD.gn`/`DEPS`; всё остальное — в `//pelix`.

### 3.2 Мосты: Electron IPC → Mojo

| Сейчас | В Chromium |
|---|---|
| `ipcRenderer.invoke('pelix:call', method, payload)` в `chrome-preload.js`/`internal-preload.js` | `pelix.mojom.PelixChrome`/`PelixInternal` (по одному интерфейсу на группу методов, сгенерированные JS-биндинги `*.mojom-webui.js` в WebUI) |
| `contextBridge.exposeInMainWorld('pelixChrome', …)` | те же имена в WebUI (тонкая JS-обёртка над Mojo), чтобы `renderer/**` не переписывать |
| `ipcRenderer` в `page-preload.js` (уведомления, пароли, перевод) | `RenderFrameObserver` + isolated world скрипт + `pelix.mojom.PelixPage`; проверка origin в browser-слое |
| `pelix://` / `pelix-media://` | `WebUIConfig` (`chrome://pelix/...`) для UI; `URLLoaderFactory` для `pelix-media://` с `safeJoin`/Range |
| `session.webRequest` | `URLLoaderRequestInterceptor`/`URLLoaderThrottle` + `CookieManager` |
| `setPermissionRequestHandler` | `PermissionManager` + `ContentSetting` |
| `session.extensions.loadExtension` | `//extensions` (`ExtensionService`, `ExtensionRegistrar`) |
| `BrowserWindow` splash/accounts | `WebUI`-страницы в отдельных `views::Widget` или в том же WebUI-процессе |
| `Notification` (Electron) | `PlatformNotificationService` |
| `executeJavaScript` для музыки/перевода | isolated world скрипты + structured messaging |

**Проверка контракта:** таблица «метод Electron IPC → Mojo-метод → обработчик» в `//pelix/common/pelix_ipc_map.md`; CI-тест полноты.

### 3.3 Переиспользование `renderer/` и локалей

- `renderer/**` копируется в `//pelix/resources/renderer/` без изменения вёрстки; меняются только загрузчики API (`window.pelixChrome`, `window.pelix`), которые в WebUI реализуются JS-обёрткой над Mojo.
- `locales/ru.json`, `locales/en.json` — в `//pelix/resources/locales/`; WebUI получает словарь через Mojo (как `i18n.dict` сейчас). Строки C++ — через загрузку этих же JSON (без зашитых строк).
- `assets/` (логотип, звуки, обои) — через `pelix-media://`/`chrome://pelix-assets/`.
- Правила AGENTS.md сохраняются: логотип только `assets/brand/original/pelix-logo-original.png` (не изменять), генерация вариантов скриптом.

### 3.4 Тестирование

| Уровень | Инструмент | Что покрывает |
|---|---|---|
| Unit (JS) | `node --test tests\unit\` | defaults, i18n, music (35), newtab (8), session-store (2), toolbar (8) — логика, остающаяся JS/WebUI |
| Unit (C++) | gtest (`//pelix/*_unittest.cc`) | tab model, profile manager, adblock engine, session store, vault (совместимость формата), net throttle |
| Browser tests | `browser_tests`/`content_browsertests` или собственные | окно, вкладки, WebUI, навигация, permissions |
| E2E | `tests/e2e.js` → `tests/e2e-chromium.js` (CDP по `--remote-debugging-port`) | сценарии baseline + новые: профили, приватные окна, сессия, блокировка, панель кнопок |
| Smoke прототипа | `tests/prototype/proto-smoke.js` | 45 проверок CEF-прототипа (уже зелёные) |
| Производительность | `tests/perf/bench.js` | idle/tabs10/time-to-interactive/утечки |

## 4. Оценка трудозатрат (ориентир)

| Этап | Оценка (чел.-мес.) | Комментарий |
|---|---:|---|
| 0. Аудит/прототип | 0,5 (сделано) | CEF-прототип + документы + замеры |
| 1. Инфраструктура сборки | 0,5–1 | зависит от доступности хоста и скорости сети |
| 2. Каркас (окно, WebUI chrome, вкладки, профили, сессия, клавиши) | 3–5 | основной объём C++ |
| 3. Сеть/блокировщик/permissions | 1,5–2,5 | порт движка фильтров, cookies-политики, permissions |
| 4. Сервисы (загрузки, пароли, расширения, музыка, перевод, PiP, скриншоты, Game Mode, монитор, обновления, страницы) | 4–6 | расширения — в основном интеграция `//extensions` |
| 5. Миграция данных | 0,5–1 | cookies/localStorage — самая неопределённая часть |
| 6. Производительность/безопасность/качество | 1,5–2,5 | итеративно |
| 7. Упаковка/установщик/релиз | 0,5–1 | Inno Setup, подпись, приёмка |
| **Итого** | **~12–20 чел.-мес.** | один инженер — 1,5–2 года; команда 2–3 человека — 6–10 мес. |

Оценка грубая, для планирования; ключевые риски — R-01, R-04, R-05, R-07, R-08 (`MIGRATION_RISKS.md`).

## 5. Что можно сделать уже сейчас (в этом репозитории, без сборки Chromium)

1. **P0 по производительности старого PELIX**: профилирование 37 % ядра в простое и устранение причины (даёт пользу пользователям немедленно).
2. **P2 по безопасности legacy**: проверка `senderFrame.url` в IPC (F-04), асинхронный scrypt (F-05), проверка подписи CRX3 или явное предупреждение (F-01), подпись манифеста обновлений (F-02).
3. **Подготовка WebUI-слоя**: вынести из `preload/*.js` таблицу методов `window.pelixChrome`/`window.pelix` и сгенерировать Mojo-контракт; адаптер `renderer/shared/api.js`, умеющий работать и через Electron preload, и через Mojo-биндинги (облегчит этап 2).
4. **Адаптация E2E** к запуску произвольного Chromium-бинарника по CDP (параметр `PELIX_EXE`) — прототип уже проверяет, что схема работает.
5. **Расширение `tests/perf/bench.js`** по §4 `PERFORMANCE_ROADMAP.md` (T_interactive, 20 вкладок, длительный простой).

## 6. Критерии готовности миграции (Definition of Done)

- [ ] Пин Chromium 159.0.8154.113 (или актуальный stable на дату релиза) собирается из исходников на целевом хосте; сборка воспроизводима по инструкции.
- [ ] PELIX-окно с оригинальным `renderer/chrome` (и side/overlay), все 9 внутренних страниц + splash/accounts работают в WebUI.
- [ ] Все пункты `CURRENT_FEATURES_INVENTORY.md` со статусом [x]/[!] перенесены и проверены; сознательные ограничения — в `docs/LIMITATIONS.md`.
- [ ] Sandbox включён; `//extensions`; подписанный манифест обновлений; аудит безопасности без критичных находок.
- [ ] E2E/юнит-тесты зелёные на релизной сборке; ручной чек-лист `MIGRATION_RISKS.md` §3 пройден.
- [ ] Цели `PERFORMANCE_ROADMAP.md` v1 достигнуты; замеры зафиксированы.
- [ ] Установщик per-user и портативная сборка проверены; SHA-256 зафиксированы; реальные данные пользователя не пострадали (миграция только через копию/бэкап).
- [ ] Обновлены README, INSTALL, `docs/HANDOFF.md`, `TASKS.md`, `docs/QA-REPORT.md`; финальный отчёт с коммитами.

## 7. Ссылки

- `CHROMIUM_ARCHITECTURE_AUDIT.md` — текущая архитектура, целевая архитектура Chromium, пин версии, лицензии, блокеры сборки, CEF-прототип.
- `CURRENT_FEATURES_INVENTORY.md` — полный перечень функций и их судьба.
- `PERFORMANCE_BASELINE.md`, `PERFORMANCE_ROADMAP.md` — замеры и цели.
- `SECURITY_AUDIT.md` — находки и требования безопасности.
- `MIGRATION_RISKS.md` — реестр рисков и чек-лист приёмки.
- `prototype/README.md` — прототип CEF 158 (сборка, запуск, тесты, ограничения).
