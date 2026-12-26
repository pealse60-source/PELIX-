# Инвентаризация возможностей PELIX (baseline 1.0.0 / Electron 45.8.2)

Дата: 2026-12-26 · База: коммит `eff1a84` · Назначение: полный перечень функций, которые обязаны сохраниться при переходе на Chromium, с указанием где реализовано, чем подтверждено и как переносится.

Обозначения в колонке «Статус baseline»:
- **[x] unit** — покрыто юнит-тестами из `tests/unit/` (в этой сессии: 64/64 PASS);
- **[x] E2E** — проверяется в `tests/e2e.js` на реальном Electron (в этой сессии: 28/28 PASS);
- **[x] код** — реализация подтверждена чтением исходников в ходе аудита этой сессии; автотестами именно этой функции в текущем наборе не покрыта (ручная проверка из прошлых итераций, если была, указана отдельно);
- **[!]** — реализовано, но требует ручной проверки на живых сервисах/играх/реальных данных; **[-]** — сознательное ограничение (`docs/LIMITATIONS.md`).

> **Важно о покрытии тестами.** E2E-набор этой сессии (`tests/e2e.js`, 28 проверок) покрывает: стартовую страницу (рендер, стили, геометрия затмения/словесного знака, живые данные виджета монитора, интеракции), переключение Game Mode/профиля в виджете, звуки (проводка/мьют/выключенный модуль), живые обои (анимация, пауза в Game Mode, галерея в настройках), 8 внутренних страниц `pelix://` (рендер/стили/без ошибок консоли; всего с newtab — 9), рейку newtab (layout IPC, режим правки, `?edit=1`, Esc), панель кнопок chrome (дефолты, layout IPC, правка на панели, WYSIWYG в настройках, отсутствие ошибок консоли). Всё остальное из таблиц ниже проверено аудитом кода и/или требует ручной проверки — это явно указано в каждой строке.

## 0. Сводка

| Показатель | Значение |
|---|---|
| Строк JS: main / preload / renderer | ~10 300 / 426 / ~8 100 |
| Модулей main | 36 (+2 в `adblock/`) |
| Ключей локализации ru / en | 1256 / 1256 (паритет) |
| Внутренних страниц `pelix://` | 9: newtab, settings, downloads, history, bookmarks, monitor, passwords, blocked, error (+ splash/accounts — отдельные окна) |
| Юнит-тесты (факт) | **64 / 64 PASS** (`node --test tests\unit\`) |
| E2E (факт, реальный Electron) | **28 / 28 PASS** (`node tests\e2e.js`) |
| Прототип CEF 158 | **45 / 45 PASS** (`node tests\prototype\proto-smoke.js`) |
| Установщик прототипа | **15 / 15 PASS** (`tests\prototype\installer-smoke.ps1`) |

> Расхождение с `TASKS.md`/`docs/HANDOFF.md`/`docs/QA-REPORT.md`: там указаны 56 юнит- и 24 E2E-теста и 1233 ключа i18n. Это устаревшие числа. Фактические значения на коммите `eff1a84`: **64 юнит-, 28 E2E-проверок**, 1256×2 ключей локализации (перепроверено в этой сессии).

---

## 1. Ядро браузера и окно

| Возможность | Где реализовано | Статус baseline | В прототипе | Перенос в полный Chromium |
|---|---|---|---|---|
| Запуск, один экземпляр, `userData=%APPDATA%\PELIX`, корректное завершение после закрытия всех окон | `main/main.js`, `main/window-manager.js` | [x] E2E (запуск/закрытие), код | [x] (`--userdata`, `logs\proto.log`, `Cef.Shutdown()`) | `PelixBrowserProcess` + `ProcessSingleton`; данные в `%APPDATA%\PELIX\` |
| Кастомное frameless-окно, тёмная тема, кнопки свернуть/развернуть/закрыть | `controller.js`, `renderer/chrome` | [x] E2E (chrome-таргет, геометрия/панель), код | [x] (свои кнопки, `WM_NCHITTEST`) | `views::Widget` frameless + WebUI chrome |
| Слои: chrome, side, overlay, контентные view, split | `controller.js`, `controller-ui.js` | [x] код | [-] (одна панель + контент) | `PelixBrowserView` (views + WebUI) |
| Меню: главное, окна («+ Окно»), контекстные меню вкладок и страниц | `controller-ui.js`, `overlay` | [x] код; [!] ручное | [x] меню вкладки (закрыть/дублировать/закрепить/закрыть остальные/новая), меню профиля | Mojo → WebUI overlay |
| Масштаб интерфейса, плотность, прозрачность, свечение, анимации | `renderer/shared/*`, настройки | [x] код; [!] ручное | [-] | WebUI (без изменений) |
| Внутренние страницы: newtab, settings, downloads, history, bookmarks, monitor, passwords, blocked, error | `renderer/internal/*`, `main/protocols.js` | [x] E2E (рендер/стили/без ошибок консоли всех 9 страниц) | [x] только newtab (упрощённая) | WebUI `chrome://pelix/...` |
| Протоколы `pelix://`, `pelix-media://` (Range, MIME, safeJoin) | `main/protocols.js`, `main/media.js` | [x] E2E (страницы, обои newtab), код | [x] только `file://` локальной newtab | `URLLoaderFactory`/`WebUIConfig` + custom scheme |
| Заставка запуска `--splash` и экран выбора аккаунта `--accounts` | `main/splash.js`, `main/accounts.js`, `renderer/splash`, `renderer/accounts` | [x] код (по прошлым отчётам — CDP-пробники); в этой сессии не перепроверялись | [-] | WebUI-страницы + C++ контроллеры |
| E2E-режим (`--e2e`, изолированный `--pelix-userdata`) | `main/main.js` | [x] E2E используется тестами | [x] (`--userdata`, `--no-restore`, `--remote-debugging-port`) | сохранить флаги; CDP остаётся для тестов |

## 2. Вкладки

| Возможность | Где реализовано | Статус baseline | В прототипе | Перенос |
|---|---|---|---|---|
| Создание/закрытие/переключение, `+`, `Ctrl+T/W/Tab`, `Ctrl+1..9` | `tab-manager.js`, `tab.js`, `hotkeys.js` | [x] код; [!] ручное (E2E эти действия не проверяет) | [x] (45 проверок: Ctrl+T/W/Shift+Tab, session) | C++ `PelixTabStripModel` + `WebContents` |
| Закрепление (pin), дублирование, закрытие остальных, перетаскивание | `tab-manager.js`, `tab.js`, `renderer/chrome` | [x] код; [!] ручное | [x] контекстное меню, drag, `MoveTab` | C++ модель + WebUI-рендер |
| Ленивое создание и сон вкладок (unload, сохранение метаданных) | `tab.js` (`sleep`), `performance.js` | [x] код; [!] ручное | [x] ленивое восстановление фоновых вкладок | `WebContents::Freeze`/`Discard`, `PelixTabStripModel` |
| Mute / индикатор звука, аудио-вкладки не засыпают | `tab.js` (`audio-state-changed`), `performance.js` | [!] ручное | [-] | `WebContents::SetAudioMuted`, `AudioState` |
| Группы вкладок (ручные, авто по домену), цвета/имена | `tab-manager.js`, `controller-ui.js`, `renderer/chrome` | [x] код; [!] ручное | [-] | C++ модель группы + WebUI |
| Рабочие пространства (workspace): сохранить/поднять набор вкладок | `tab-manager.js`, `profile-context.js`, `newtab` | [x] код; [!] ручное | [-] | C++ `PelixTabStripModel` + JSON профиля |
| Split View: 2 панели, перетаскиваемая граница 30–70% | `tab.js` (`splitRole`), `controller*.js`, `overlay` | [!] ограничение: только 2 панели (`LIMITATIONS` п.10) | [-] | два `WebContents` в контейнере + WebUI-ручка |
| Страницы ошибок загрузки, восстановление после краха renderer | `tab.js` (`child-process-gone`, error page), `internal/error` | [x] E2E (рендер страницы `error`), код; [!] реальный краш — ручное | [-] | `WebContentsObserver::RenderProcessGone` + WebUI error |
| Переход по ссылкам `target=_blank` / `window.open` → новая вкладка | `tab.js` (`setWindowOpenHandler`), `controller.js` | [x] код; [!] ручное | [x] (`PelixLifeSpanHandler`, проверено smoke) | `WebContentsDelegate::AddNewContents` |
| Восстановление сессии после сбоя и запуска | `session-store.js`, `window-manager.js` | [x] код; [x] unit только `_countTabs` (`session-store.test.js`); [!] ручное | [x] `session.json`, восстановление, ленивые вкладки | `PelixSessionService` (JSON-формат сохранить) |

## 3. Навигация и омнибокс

| Возможность | Где реализовано | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Ввод URL / поиск, поисковики Google, Яндекс, Bing, DuckDuckGo, свой; префиксы `!g !y !b !d` | `url-utils.js`, `renderer/chrome`, `ipc.js` | [x] код; [!] ручное | [x] URL + поиск Google (упрощённо) | C++ `PelixOmniboxProvider` + WebUI |
| Кнопки назад/вперёд/обновить/домой | `renderer/chrome` | [x] E2E (наличие/раскладка кнопок в chrome-таргете), код | [x] (отрисовка, Alt+←/→, F5/Ctrl+R) | WebUI + `NavigationController` |
| Закладки, история, загрузки в омнибоксе (подсказки) | `controller-ui.js`, `overlay` | [x] код; [!] ручное | [-] | Mojo-запросы + WebUI popover |
| Индикатор HTTP/небезопасных форм, zoom | `renderer/chrome`, `tab.js` | [x] код; [!] ручное | [-] | `SecurityState`/`ZoomController` |
| Скриншот всей страницы | `controller-actions.js` | [x] код; [!] ручное (`LIMITATIONS` п.11) | [-] | `DevToolsAgentHost`/`PageContentCapture` |

## 4. Новая вкладка (редизайн 2026-12-25)

| Возможность | Где | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Фон `crimson-abyss`, hero с затмением и векторным словесным знаком PELIX | `renderer/internal/newtab.*`, `renderer/shared/brand.*` | [x] E2E (диск/слово/5 букв с градиентами `userSpaceOnUse`, 12 плиток, фон, стили), unit (`defaults.test.js`) | [x] упрощённая страница с официальным логотипом | WebUI без изменений |
| Левая рейка 64 px (8 пунктов + настройка/загрузки/ещё), редактор рейки, `?edit=1`, сохранение раскладки | `renderer/internal/newtab.js`, `main/newtab-layout.js`, `renderer/shared/toolbar-model.js` | [x] E2E (layout IPC: reorder/resize/hide/reset; режим правки; `?edit=1`/Esc), unit (`newtab.test.js` 8 тестов) | [-] | WebUI + `settings.json` |
| Поиск с выбором ПС, часы/дата, погода Open-Meteo (кэш 30 мин) | `newtab.js`, `services.js` | [x] E2E (переключатель ПС, часы/дата в составе виджетов); [!] сеть/данные погоды в E2E не проверяются | [-] | WebUI + `PelixWeatherService` |
| Плитки 6×2 (11 сайтов + «Добавить»), бренд-иконки, добавить/изменить/удалить/перетащить/размер | `newtab.js`, `newtab-layout.js` | [x] E2E (12 плиток, диалог плитки: 2 поля, открытие/закрытие), код; [!] перетаскивание/удаление — ручное | [-] | WebUI |
| Музыкальная панель внизу слева (4 сервиса, обложка/трек, управление, прогресс, громкость) | `newtab.js`, `main/music.js` | [x] unit (`music.test.js` 35 тестов), E2E (пустое состояние: 4 кнопки сервисов, заголовок «Музыка»); [!] живое управление сервисами — ручное | [-] | WebUI + `MediaSessionService` |
| Правая колонка: Мониторинг системы (CPU/RAM/GPU кольца, график, сеть) | `newtab.js`, `main/system-monitor.js`, `SysHelper.exe` | [x] E2E (живые сэмплы: проценты, GPU в виджете newtab), код; [!] полный монитор/сеть — ручное | [-] | WebUI + `PelixSystemMonitor` (хелпер без изменений) |
| Правая колонка: Игровой режим (тумблер, профиль из 4, статус) | `newtab.js`, `main/game-mode.js` | [x] E2E (тумблер, профили normal/max, статусы), код; [!] реальные игры | [-] | WebUI + `PelixGameModeService` |
| Верхняя строка: рабочие пространства, профиль, приватный бейдж, «+ Окно» | `newtab.js`, chrome | [x] код; [!] ручное | [-] | WebUI + Mojo |
| Адаптивность (≤1040 / ≤760 / ≤740 px) | `newtab.css` | [!] в этой сессии не измерялась | [-] | без изменений |
| Блок «Новости/RSS» | — | [-] запрещён разделом 34 ТЗ | — | не переносить |

## 5. Профили, приватность, данные

| Возможность | Где | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Профили: создание, выбор, переключение, цвет, «Запомнить выбор» | `profile.js`, `window-manager.js`, `accounts.js`, `renderer/accounts` | [x] код; [!] ручное (по прошлым отчётам — CDP-пробники) | [x] `profiles.json`, `p-<id>`, создание, переключение перезапуском | C++ `PelixProfileManager` + `BrowserContext` на профиль |
| Хранение профиля: `profiles.json`, `profiles\<id>\*.json` (атомарно tmp+rename) | `store.js`, `profile-context.js` | [x] код (атомарная запись); [!] ручное | [x] `ProfileStore` (аналог, `File.Replace`/`File.Move`) | сохранить формат JSON |
| Chromium-раздел профиля (`Partitions\profile-<id>`) | `window-manager.js`, `main.js` | [x] код | [x] `profiles\<id>\cef\…` (изоляция подтверждена smoke) | `StoragePartitionConfig` на профиль |
| Приватные окна: in-memory, без истории/паролей/сессий; удаление раздела | `window-manager.js`, `profile.js`, `tab.js` | [x] код; [!] ручное (в прототипе — проверено smoke) | [x] (`--private`, одноразовый раздел, удаляется после выхода, сессия не пишется — smoke) | `OffTheRecord` `BrowserContext` + удаление `StoragePartition` |
| Приватные окна с разрешёнными расширениями: одноразовый дисковый раздел, очистка | `main.js`, `extensions.js`, `PRIVACY.md` | [!] требует ручной проверки с расширением | [-] | `OffTheRecord` + временный `StoragePartition` |
| Очистка данных по категориям и периоду (кэш, cookies, история, загрузки-список, сессии) | `internal/settings.js`, `ipc-internal.js`, `main.js` | [x] код; [!] ручное (E2E проверяет только рендер страницы настроек) | [-] | `BrowsingDataRemover` + очистка JSON |
| Гостевой режим (в `--accounts`) = приватный | `accounts.js` | [x] код; [!] ручное | [-] | как приватный `BrowserContext` |

## 6. Приватность и блокировка

| Возможность | Где | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Движок фильтров EasyList/EasyPrivacy: исключения `@@`, типы ресурсов, third-party, домены, косметика | `main/adblock/engine.js`, `lists.js`, `tab.js` (`insertCSS`) | [x] код; [!] живая блокировка и полнота правил не проверялись автотестами в этой сессии | [-] | C++ `PelixAdblockEngine` (порт) или встроенный компонент в network service |
| Кэш списков, обновление `easylist.to` (≤1 раз в 24 ч), статистика по сайту | `lists.js`, `network.js`, настройки | [x] код; [!] ручное | [-] | `PelixAdblockService` |
| Белый список, отключение для сайта, общий выключатель | `network.js`, настройки | [x] код; [!] ручное | [-] | `ContentSettings`/профиль |
| URLhaus: локальный блок-лист + страница блокировки; сетевые запросы отключены (нужен Auth-Key abuse.ch) | `network.js`, `internal/blocked.html`, `lists.js` | [x] код (сеть отключена), E2E только рендер `blocked`; [-] онлайн-обновление | [-] | локальный список в `settings`/`blocklist.json` |
| Cookies-политики: все / блокировать сторонние / блокировать все (Cookie/Set-Cookie) | `network.js`, настройки | [x] код; [!] ручное | [-] | `CookieManager`/`CookieSettings` |
| Разрешения сайтов: запрос через overlay, «Запомнить» по origin, управление в настройках; список в `network.js` (`AUTO_DENY`) | `network.js`, `controller-ui.js`, `overlay` | [x] код; [!] ручное | [-] | `PermissionManager` + WebUI-диалог |
| Уведомления сайтов: перехват `Notification`/SW, разрешения, глобальный выключатель, mute в Game Mode | `page-preload.js`, `controller-ui.js`, `page` IPC | [x] код; [!] ручное | [-] | `PlatformNotificationService` + `PelixNotificationDelegate` |
| Прокси (ручной/PAC) | `network.js` (`setProxy`) | [!] ручное | [-] | `ProxyConfigService`/prefs профиля |
| Приватность: нет телеметрии/аналитики/crash-репортов | `docs/NETWORK.md`, проверка сети | [x] аудит кода и сетевых адресов (`SECURITY_AUDIT.md` §4) | [x] нет сети кроме переходов пользователя | сохранить |

## 7. Пароли, загрузки, расширения

| Возможность | Где | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Хранилище паролей: scrypt (N=32768, r=8, p=1) + AES-256-GCM, только шифротекст на диске; мастер-пароль; авто-блокировка 10 мин | `passwords.js`, `internal/passwords.*`, `overlay` | [x] код (алгоритм/формат проверены чтением, E2E только рендер страницы); [!] ручное — разблокировка/сохранение/чтение | [-] | C++/BoringSSL или WebCrypto; формат vault совместимый |
| Автозаполнение форм, предложение сохранить пароль, редактирование/удаление, сброс хранилища | `page-preload.js`, `services`/`ipc`, `overlay` | [x] код; [!] ручное | [-] | autofill/изолированный мир + WebUI-модалки |
| Загрузки: очередь, прогресс, пауза/возобновление/отмена/повтор, история, папка, открыть файл | `downloads.js`, `internal/downloads.*`, панель | [x] код; E2E только рендер страницы; [!] ручное (живые загрузки) | [-] | `download::DownloadManager` + `PelixDownloadObserver` |
| Defender-проверка (`MpCmdRun.exe -Scan -ScanType 3`), честное «недоступно» | `downloads.js` | [x] код; [!] ручное | [-] | без изменений, вызов из browser-слоя |
| Метка Zone.Identifier | `downloads.js` | [x] код; [!] ручное | [-] | без изменений |
| Расширения: установка из папки, `.crx`/`.zip`, по ID CWS (`clients2.google.com`), включение/отключение/удаление/обновление, список разрешений | `extensions.js`, `zip.js`, `controller-ui.js`, настройки | [x] код; [!] ограниченная поддержка Electron (`LIMITATIONS` п.1), ручное; см. F-01 в `SECURITY_AUDIT.md` | [-] | **полная платформа `//extensions`** — расширение возможностей |
| Расширения в приватных окнах (опция «разрешить») | `extensions.js`, `main.js` | [!] ручное | [-] | `OffTheRecord` + временный `StoragePartition` |

## 8. Музыка, медиа, перевод, скриншоты

| Возможность | Где | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Музыкальная панель: Spotify, YouTube Music, VK, Яндекс Музыка; метаданные Media Session, play/pause/next/prev, seek (VK), громкость | `music.js` (938 строк), `page-preload.js`, `newtab`/chrome | [x] unit 35 тестов (`music.test.js` — чистые функции/скрипты); [!] живой VK/Spotify и др. — вручную; ограничение по DOM-селекторам (`LIMITATIONS` п.8) | [-] | `MediaSessionService` + изолированный скрипт управления |
| Picture-in-Picture (`video.requestPictureInPicture()`) | `page` (нативный Chromium), `renderer` | [!] ручная проверка на видео | [-] | штатный `PictureInPictureController` |
| Перевод страницы и выделенного (`translate.googleapis.com`), восстановление | `services.js` (Translator), `controller-actions.js`, `overlay` | [x] код; [!] ручное; ограничение п.9 | [-] | `PelixTranslateService` + изолированный скрипт |
| Скриншот всей страницы | `controller-actions.js` | [x] код; [!] ручное; ограничение п.11 | [-] | `PageContentCapture`/CDP |
| Медиа-протокол `pelix-media://` (обои, звуки, курсоры, Range) | `media.js` | [x] код + E2E (фон newtab `crimson-abyss.png`, звуки/обои в настройках), [!] Range/большие файлы — ручное | [-] | custom scheme handler |
| Автовоспроизведение (`autoplayPolicy: no-user-gesture-required`) | `controller.js`, `tab.js` | [x] код | [x] (`autoplay-policy=no-user-gesture-required`) | prefs профиля |

## 9. Game Mode, производительность, мониторинг

| Возможность | Где | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Game Mode: ручной тумблер, профили `max/balanced/normal/custom`, горячие клавиши | `game-mode.js`, `performance.js`, `newtab` | [x] E2E (тумблер, профили normal/max, статусы); код; [!] реальные игры | [-] | `PelixGameModeService` + WebUI |
| `Pelix.GameWatcher.exe`: Win32-опрос foreground-окна, watchlist/привязки процессов, действия minimize/background/nothing, восстановление | `helpers/GameWatcher.cs`, `game-mode.js` | [x] код; [!] только ручная проверка с реальной игрой (нет в автотестах); ограничение п.6 | [-] | без изменений (внешний процесс) |
| Game HUD в overlay: музыка, загрузки, вкладки, монитор, уведомления, профиль | `renderer/overlay`, `controller-ui.js` | [x] код; [!] ручное; HUD только внутри окна браузера (п.7) | [-] | WebUI overlay + C++ сервис |
| Адаптивный движок: сон по времени, memory guard (SysHelper или размер приложения), профили, троттлинг | `performance.js` | [x] код; [!] под нагрузкой не проверялся | [-] | `PelixPerformanceManager` + `WebContents::Freeze`/`Discard`/`SetPriority` |
| System Monitor: CPU/RAM/сеть/GPU (`nvidia-smi`), страница монитора, живые кольца на newtab, диагностика | `system-monitor.js`, `SysHelper.exe`, `internal/monitor.*`, `newtab` | [x] E2E (живые сэмплы в виджете newtab, процент и GPU); E2E рендер страницы `monitor`; код; [!] сеть/ручное на машинах без NVIDIA — «н/д» | [-] (GPU проверен в прототипе через CDP) | `PelixSystemMonitor` + webui `chrome://pelix/monitor` |
| Аппаратное ускорение: настройка с перезапуском, обработка `child-process-gone` | `main.js`, `services`, настройки | [x] код; [!] ручное | [x] GPU `NVIDIA GeForce GTX 950` (CDP `SystemInfo.getInfo`) | `GpuDataManager`/`GpuFeatureInfo` + флаг запуска |
| Mica/Acrylic (Win11) | `controller.js` (`backgroundMaterial`) | [!] только Win11 22H2+ (на Win10 — тёмный фон) | [-] | `DwmSetWindowAttribute`/`SystemBackdrop` |

## 10. Персонализация

| Возможность | Где | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Темы: тёмная, светлая, AMOLED, пользовательские, библиотека «Мои темы», preview; пресеты оформления (включая GX Minimal) и попап «Быстрая настройка» (Easy Setup) | `renderer/shared/gx-presets.js`, `main/theme-codec.js`, `renderer/internal/settings.*`, `renderer/overlay/overlay.*` | [x] unit (`themes.test.js`); E2E (рендер, save/apply/overwrite/delete, Easy Setup live-применение пресета/акцента/формы/обоев/сброса, переход в Настройки); [!] экспорт/импорт `.pelix-theme.json` — нативный диалог, ручное | [-] | WebUI (без изменений) |
| Раскладка: позиция вкладок, сайдбар, плотность, масштаб, анимации, свечение, прозрачность | `toolbar-model.js`, `toolbar-layout.js`, настройки | [x] unit (`defaults.test.js` частично, `toolbar.test.js`); [x] код; [!] ручное | [-] | WebUI |
| Обои: встроенные + импорт (PNG/JPG/WebP/GIF/BMP/AVIF, видео MP4/WebM/M4V ≤200 МБ), удаление, затемнение | `media.js`, `renderer/shared`, настройки | [x] код; E2E (фон newtab, галерея обоев в настройках); [!] импорт/видео — ручное | [-] | WebUI + `pelix-media://` |
| Живые обои: 4 Canvas-сцены (eclipse, mist, grid, ash), 30/60 FPS, пауза в скрытой вкладке/Game Mode, остановка при выключенных модулях | `renderer/shared/live-walls.js`, `newtab.js` | [x] E2E (анимация, пауза в Game Mode, возобновление, галерея/превью в настройках) | [-] | WebUI (без изменений) |
| Звуки интерфейса: 9 WAV-событий, модуль «Звуки», громкость, группы, прослушивание; silent системных уведомлений | `renderer/shared/sounds.js`, `assets/sounds`, `window-manager.js`, настройки | [x] E2E (проводка/плей/мьют/выключенный модуль, превью в настройках), код | [-] | WebUI + `SoundService` |
| Библиотеки: анимации, звуки, обои, эффекты; «Мои темы» (save/apply/remove/export/import); курсоры (встроенные + импорт/удаление) | `renderer/internal/settings.*`, `main/media.js`, `main/theme-codec.js` | [x] unit + E2E (темы, курсоры); [!] нативные диалоги импорта/экспорта — ручное | [-] | WebUI |
| Боковая панель: сайты add/remove/reorder, сворачивание, закрепление, открытие во вкладке | `renderer/chrome/side.*`, `controller.js` | [x] код; [!] ручное | [-] | WebUI + `sideView`-аналог |
| Музыкальная полоса в chrome | `renderer/chrome` | [x] код; [!] ручное | [-] | WebUI |
| Панель кнопок (тулбар): перемещение/размер 24–48 px/скрытие/сброс, редактор на панели и WYSIWYG в настройках, миграция раскладок | `toolbar-model.js`, `main/toolbar-layout.js`, `renderer/chrome`, `settings.js` | [x] unit (`toolbar.test.js` 8 тестов) + E2E (5 проверок: дефолты, layout IPC, правка на панели, WYSIWYG и синхронизация с chrome, отсутствие ошибок консоли) | [-] | WebUI + C++-валидатор раскладки (или оставить JS в WebUI) |
| Курсоры: системный, 4 встроенных SVG-темы (gx, blade, dot, cross), импорт `.cur/.ani/.png` и удаление; применяются к chrome/overlay/внутренним страницам | `renderer/shared/cursors.js`, `renderer/internal/settings.*`, `main/media.js` | [x] unit (`themes.test.js`); E2E (встроенный gx, кастомный PNG через `pelix-media://`, удаление и возврат к системному); [!] реальные `.cur/.ani` — ручное; ограничение п.13 | [-] | WebUI + `ui::CursorLoader` (для нативных областей) |

## 11. Горячие клавиши

| Возможность | Где | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Назначаемые действия, переназначение, отключение, конфликты, сброс; `before-input-event` на всех WebContents | `main/hotkeys.js`, настройки → «Горячие клавиши» | [x] код; [!] ручное (в этой сессии автотестами не проверялось) | [x] базовый набор (Ctrl+T/W/L, Ctrl(+Shift)+Tab, Ctrl+1..9, F5/Ctrl+R, Alt+←/→) | `views::Accelerator`/`PreHandleKeyboardEvent` + таблица в профиле |

## 12. Обновления, бэкапы, локализация, сборка

| Возможность | Где | Статус | В прототипе | Перенос |
|---|---|---|---|---|
| Бэкапы сессии: по расписанию (5 мин), ручной, восстановление, ротация 12; подсчёт вкладок в снапшотах | `session-store.js`, настройки | [x] код; [x] unit только подсчёт вкладок (`_countTabs`, `session-store.test.js`); [!] бэкапы/ротация — ручное | [-] | `PelixSessionService` (JSON совместимый) |
| Клиент обновлений: HTTPS-манифест, SHA-256, changelog, «позже», версия; без фида — честное сообщение | `services.js` (`Updater`), настройки | [x] код; [-] своего сервера нет; [!] нет подписи манифеста (`SECURITY_AUDIT.md` F-02) | [-] | `PelixUpdateClient` + подпись манифеста |
| Обновление расширений | `extensions.js` | [x] код; [!] ручное | [-] | `//extensions` |
| Локализация ru/en (1256 ключей, паритет), `extract-i18n.js` | `locales/*.json`, `main/i18n.js`, `renderer/shared/i18n.js` | [x] unit (`i18n.test.js` 6 тестов) | [-] (тексты прототипа захардкожены — только прототип) | те же JSON в WebUI; строки C++ — из словаря |
| Сборка `dist\PELIX-win32-x64` (`@electron/packager`) | `scripts/package.ps1` | [x] ранее собрано (362,4 МБ по `HANDOFF.md`); в этой сессии не пересобиралось | [x] `dotnet build` → 454,9 МБ (`bin\Release\net462\win-x64\`, 251 файл) | `autoninja` → `out\Release` → упаковка |
| Установщик per-user Inno Setup (`PrivilegesRequired=lowest`, `{localappdata}\Programs\PELIX`, без автозапуска) | `installer/pelix.iss`, `scripts/build-installer.ps1` | [x] ранее собран `dist\installer\PELIX-Setup-1.0.0.exe` (113,9 МБ); в этой сессии не пересобирался; Inno Setup 7.1.1 установлен per-user в `.tools\InnoSetup` | [x] установщик прототипа: `prototype\dist\installer\PELIX-ChromiumPrototype-Setup-0.1.0.exe` (142,7 МБ; 15/15 smoke-проверок) | тот же Inno Setup |

## 13. Сознательно отсутствующие функции (раздел 34 ТЗ — не добавлять)

AI-режим, VPN-сервер, генератор паролей, заметки, RSS/новости, тест скорости, чтение вслух, автообновление страниц, автоудаление дубликатов, авто-затемнение, жесты мышью, автосмена поисковика по языку, импорт из браузеров, HTML-импорт/экспорт закладок, PWA, системная запись экрана, скриншоты рабочего стола, калькулятор/календарь/конвертеры в тулбаре, автозапуск с Windows.

## 14. Что проверено автотестами в миграционной сессии

- `node --test tests\unit\` → **64/64 PASS**: `defaults.test.js` (5), `i18n.test.js` (6), `music.test.js` (35), `newtab.test.js` (8), `session-store.test.js` (2), `toolbar.test.js` (8).
- `node tests\e2e.js` → **28/28 PASS** на реальном Electron 45.8.2 с изолированным `--pelix-userdata`: стартовая страница (рендер, стили, геометрия eclipse/wordmark, живые данные виджета монитора, интеракции «ещё»/поисковик/диалог плитки), Game Mode в виджете, звуки, живые обои (анимация, пауза в Game Mode, галерея/превью в настройках), рендер всех 8 остальных внутренних страниц (`settings`, `history`, `bookmarks`, `downloads`, `monitor`, `passwords`, `blocked`, `error`), возврат на newtab, рейка newtab (3 блока), панель кнопок chrome (4 блока + отсутствие ошибок консоли).
- `node tests\prototype\proto-smoke.js` → **45/45 PASS** (прототип CEF 158; см. §4.4 `CHROMIUM_ARCHITECTURE_AUDIT.md`).
- `powershell -File tests\prototype\installer-smoke.ps1` → **15/15 PASS** (тихая per-user установка прототипа → файлы/реестр HKCU → запуск установленного exe с изолированным `--userdata` → окно 1280×800 «Новая вкладка — PELIX», 6 субпроцессов CEF → штатное закрытие с кодом 0 → нет процессов-сирот → тихое удаление → каталог и запись HKCU удалены; контрольные суммы содержимого `%APPDATA%\PELIX` до/после совпали; `%LOCALAPPDATA%\Programs\PELIX` не создавался).
- `node tests\perf\bench.js --rounds=3` → замеры производительности (см. `PERFORMANCE_BASELINE.md`), 18 запусков, все `gracefulExit=true`.

**Не покрыто автотестами и требует ручной проверки:** живая блокировка рекламы/трекеров и cookies-политики, реальные игры (GameWatcher/HUD), живой VK/Spotify/YouTube Music/Яндекс, PiP, расширения из CWS и приватные окна с расширениями, перевод, Defender, прокси, уведомления, разрешения сайтов, автозаполнение паролей, реальный краш renderer, длительная утечка памяти, ручная проверка splash/accounts в этой сессии.

## 15. Артефакт: установщик проверочного прототипа

| Параметр | Значение |
|---|---|
| Файл | `prototype\dist\installer\PELIX-ChromiumPrototype-Setup-0.1.0.exe` (не коммитится, `prototype/**/dist/` в `.gitignore`) |
| Размер | 142,7 МБ |
| SHA-256 | `4eefa830cdf04a02886b4e0fef433c3895f9df60e78d1e84c086b67936162fe7` |
| Скрипт | `prototype\installer\pelix-proto.iss`, сборка `prototype\build-installer.ps1` (Inno Setup 7.1.1) |
| Установка | per-user, `PrivilegesRequired=lowest`, `%LOCALAPPDATA%\Programs\PELIX-ChromiumProto`, отдельный AppId, без автозапуска |
| Данные | `%APPDATA%\PELIX-Chromium` (при тихом удалении не удаляются; интерактивное удаление предлагает удалить только этот каталог) |
| Проверка | `tests\prototype\installer-smoke.ps1`: 15/15 PASS |
| Важно | Это установщик **только прототипа**; он не заменяет `installer\pelix.iss`/`scripts\build-installer.ps1` и не является релизным установщиком PELIX на Chromium |
