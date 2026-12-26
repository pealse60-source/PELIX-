# PELIX — передача следующей сессии

Дата: 2026-12-26 · Версия: 1.0.0 · Ветка: `main` · Статус: добавлены кнопки действий расширений на панели инструментов и всплывающие окна `default_popup`; тесты 89/89 unit и 38/38 E2E проходят

---

## Кнопки и всплывающие окна расширений на панели — 2026-12-26 (последняя)

**Статус:** готово и проверено (unit 89/89, E2E 38/38). Встроенный VPN/прокси не добавлялись. Реальный профиль `%APPDATA%\PELIX` не затрагивался (E2E использует `--pelix-userdata=test-results/e2e-userdata`).

### Что сделано

- **Метаданные кнопки** (`main/extensions.js`): `extractActionMeta()` читает `action` → `browser_action` → `page_action` (MV3/MV2) и берёт `default_popup`, `default_title`, `default_icon`. `analyzeManifest()` больше не помечает эти поля как неподдерживаемые; предупреждения остаются для `page_action` (показывается всегда, без условий по URL), MV3 partial, `declarative_net_request`, `side_panel`, `native_messaging_hosts`, `proxy` и неизвестных разрешений. `actionFor(record, rt)` отдаёт `{type, title, popup, popupUrl, icon}`; `icon` — data URL: растровые иконки ужимаются `nativeImage` до 32 px PNG (чтобы не раздувать каждое state-сообщение), svg/gif/webp инлайнятся до 128 КБ, путь иконки проверяется `resolveInsideRoot()` (без выхода из папки расширения). Кэш `_actionCache` сбрасывается в `_save()` (загрузка/переключение/удаление/перезагрузка). Добавлен `reload(id)` — перезагрузка включённого расширения из сохранённой папки со снятием старого runtime.
- **Кнопки на панели** (`renderer/chrome/chrome.js`, `chrome.css`): для каждого включённого и загруженного расширения с действием рисуется `button.tbtn.ext-btn[data-act="ext-action"][data-id]` с `<img class="ext-ic">` (или SVG-puzzle, если иконки нет), `title` = `default_title || имя расширения`. Кнопки стоят непосредственно перед кнопкой «Расширения» (или в конце правой зоны, если она скрыта), не имеют `data-tb` и не входят в раскладку/редактор панели; в режиме правки скрыты CSS, при ширине <660 px получают `hide-l2`. Клик → `extension.action` с прямоугольником кнопки; правый клик → `extension.menu`; открытый popup помечается классом `open` и `aria-expanded="true"`. При открытом popup нажатие мыши в chrome вне кнопок действий шлёт `extension.popup {cmd:'close'}`.
- **Popup** (`main/controller.js`, `preload/extension-popup-preload.js`): ленивый `WebContentsView` в сессии окна (обычная сессия профиля или приватная сессия окна), `preload/extension-popup-preload.js`, `contextIsolation:true`, `sandbox:true`, `nodeIntegration:false`, без `backgroundThrottling`. Вставляется в `contentView.children` на индекс `overlayView` (выше вкладок, ниже меню/оверлеев), скрыт до первого замера размера (страховой таймер 450 мс), позиционируется у кнопки: правый край popup совмещён с правым краем кнопки (если не помещается — левый край по кнопке), `y = низ кнопки + 4`, при нехватке места снизу переворачивается вверх, затем клампится в окно с отступом 6 px; размер — по содержимому, максимум 800×600, стартовый fallback 320×240. Preload: синхронно берёт у main снимок активной вкладки, патчит `chrome.tabs.query`/`tabs.get(-1)` в main world (активная вкладка PELIX как синтетическая запись `id:-1`, фильтр `chrome-extension:` вкладок, поддержка `active/currentWindow/lastFocusedWindow/windowId/url/title/status/pinned/...`, callback и Promise), меряет контент (Range + объединение видимых потомков, `position:fixed` пропускается, ResizeObserver + MutationObserver + 10 опросов по 200 мс) и шлёт `pelix-ext-popup-size`; Escape шлёт `pelix-ext-popup-command 'close'` (main также ловит Escape в `before-input-event`).
- **Закрытие popup**: `window.close()`/`destroyed`, Esc, клик вне кнопки в chrome, переключение вкладки (`onTabFocus`, `tabsChanged`, `attachTabView`), `setOverlay`/`closeTransientOverlay` (меню, панели, blur окна), `onWorkspaceChanged`, `runAction`, `_onClosed`, изменение списка расширений (`_syncExtensionPopup`: отключение/удаление/обновление/смена popup). Навигация внутри popup разрешена только по `chrome-extension://<runtimeId>/`; http(s)-ссылки (`will-navigate`, `window.open`, `setWindowOpenHandler`) открываются новой активной вкладкой, popup закрывается. Ошибка загрузки (кроме `ERR_ABORTED`) → тост `extensions.popupLoadFailed`.
- **Контекстное меню кнопки** (`main/controller-ui.js openExtensionMenu`): «Настройки» (если есть `options_ui`/`options_page`), «Перезагрузить», «Отключить»/«Включить», «Удалить» (через существующие команды панели расширений), «Управление расширениями» (`openExtensionsPanelFromLast`); заголовок — имя расширения. Кнопка без `default_popup` не изображает обработчик: показывается тост `extensions.noPopup` (в Electron нет доставки `chrome.action.onClicked`).
- **Приватные окна**: `_privateExtRuntime` хранит runtime расширений, загруженных в приватной сессии окна (`_loadPrivateExtensions`); кнопки приватного окна строятся только по этим runtime, обычного — только по `extensions.runtime`.
- **IPC и безопасность** (`main/ipc.js`, `main/window-manager.js`): `handleUi` получил `extension.action`, `extension.popup`, `extension.menu`. Каналы popup-preload (`pelix-ext-popup-info` sync, `pelix-ext-popup-size`, `pelix-ext-popup-command`) принимаются только от main frame `webContents`, найденного через `findExtPopupByWebContents()`; в `findUiByWebContents()` popup нет, поэтому `pelix:call` из popup запрещён (проверено E2E: `typeof window.pelixChrome === 'undefined'`, `require` недоступен).
- **Состояние chrome**: в `buildChromeState()` добавлены `extensionActions` (`[{id,type,title,icon,hasPopup}]`) и `extensionPopup` (`{id,title}` или `null`). `list()` расширений не менялся.
- **Локали**: `extensions.menu.manage`, `extensions.menu.reload`, `extensions.noPopup`, `extensions.popupLoadFailed` в `locales/ru.json` и `locales/en.json` (структурный паритет сохранён).

### Проверено в этой итерации

| Проверка | Команда | Результат |
|---|---|---|
| Юнит-тесты | `node --test tests\unit\` | **89 / 89 PASS** (+8 в `tests/unit/extensions.test.js`) |
| E2E (реальный Electron, изолированный профиль с 2 фикстурами расширений) | `node tests\e2e.js` | **38 / 38 PASS** (+4 проверки кнопок/popup/меню, `test-results/e2e-out.txt`) |

### Ограничения (честно)

- Нет badge и динамических `chrome.action.setIcon/setTitle/setBadgeText/setPopup`: иконка/подпись фиксируются на момент загрузки/обновления; `page_action` показывается всегда.
- Нет `chrome.action.onClicked` — клик по кнопке без `default_popup` показывает тост.
- Popup — прямоугольный слой без стрелки/тени; `chrome.tabs.query` в popup видит активную вкладку PELIX (синтетическая запись) и собственные контексты расширения, но не полный список вкладок браузера; `chrome.tabs.executeScript`/`scripting` на произвольных страницах Electron не предоставляет.
- Приватное окно использует runtime, загруженный при его создании: включение расширения с «Разрешить в приватных окнах» подхватывается после открытия нового приватного окна.
- Реальные расширения из Chrome Web Store (VPN/прокси, сложные MV3-popup) вручную не проверялись — только фикстуры распакованных расширений. Подробнее — `docs/LIMITATIONS.md` п. 1.

### Следующая задача

1. Перезапустить открытый PELIX и вручную проверить кнопки/popup на реальном профиле с установленным расширением (включая кнопку без popup и контекстное меню).
2. При необходимости — пересобрать `dist/` и установщик (`scripts\package.ps1` → `scripts\build-installer.ps1`) и прогнать E2E упакованной сборки.

---

## Свободный редактор новой вкладки: перетаскивание и размер каждого объекта — 2026-12-26 (предыдущая)

**Статус:** готово и проверено (unit 81/81, E2E 34/34, лог `test-results/e2e-latest.log`, скриншот `test-results/shot-free.png`). Реальный профиль `%APPDATA%\PELIX` не затрагивался.

### Что сделано

- **Свободное перемещение и масштаб всех объектов новой вкладки** в существующем режиме «Настроить новую вкладку» (меню «⋮» → «Настроить новую вкладку» или `?edit=1`). Прозрачный слой `#ntFreeLayer` поверх контента рисует рамку с меткой у каждого объекта: верхняя панель `.nt-top`, часы, приветствие, дата, день недели, погода, глаз, надпись PELIX, поиск, музыкальная панель, каждая плитка и плитка «Добавить сайт».
  - перетаскивание — за рамку (смещение в px), масштаб — за правый нижний уголок или кнопками `−`/`+` в плавающей панели выбранного объекта (шаг 5%);
  - «Сбросить объект» в плавающей панели возвращает только выбранный объект; общая кнопка «Сбросить» в верхней панели редактора сбрасывает и раскладку, и все объекты;
  - вне режима редактирования слой скрыт, объекты сохраняют позицию/масштаб, а обычные клики (поиск, плитки, переключатель ПС) работают как раньше.
- **Хранение и валидация:** карта `layout.newtabFree` (`ключ → { x, y, s }`), ключи `top|clock|greet|date|weekday|weather|eye|wordmark|search|music|tile-add|tile:<id>`; значения по умолчанию не сохраняются. Санитайзер в main (`main/newtab-layout.js`) и общая модель (`renderer/shared/newtab-model.js`): смещение ±4000 px, масштаб 0.4–3 (2 знака), до 200 ключей, неизвестные ключи и плитки отбрасываются. `reset: true` очищает `newtabFree`; `renderer/internal/settings.js` синхронизирует карту при сохранении раскладки.
- **Плитки:** каждой плитке назначен стабильный `data-tile-id` (для старых плиток без `id` — детерминированный `tile-legacy-<i>`), поэтому привязка не зависит от порядка.
- **Тесты:** unit 81/81 (дефолт/сброс, санитайзер и лимиты, персистентность, локали, маркеры HTML/JS); E2E 34/34 — две новые проверки: перетаскивание часов/плитки, масштаб поиска уголком, масштаб кнопкой `+`, сброс объекта, сохранение после выхода из режима и после перезагрузки, общий «Сбросить» и отсутствие следов после него. В запуск E2E добавлен `--disable-features=CalculateNativeWinOcclusion`, чтобы перекрытое тестовое окно не считалось скрытым (иначе на загруженном рабочем столе замирали таймеры/rAF в проверках обоев и настроек).
- **Не реализовано (отклонено):** встроенный VPN (запрещён разделом 34 ТЗ; в Electron нет `chrome.proxy`, своего VPN-сервера/учётных данных нет) и автопрохождение капчи (обход антибот-защиты требует внешних сервисов и скрытого трафика — противоречит правилам 3 и 4 AGENTS.md). Безопасные альтернативы: системный VPN/прокси на уровне ОС; для капчи — ручное прохождение на странице (браузер её не обходит и не подменяет).

### Проверено в этой итерации

| Проверка | Команда | Результат |
|---|---|---|
| Юнит-тесты | `node --test tests\unit\` | **81 / 81 PASS** |
| E2E (реальный Electron, изолированный профиль) | `node tests\e2e.js` | **34 / 34 PASS** (`test-results/e2e-latest.log`) |

### Следующая задача

1. Перезапустить открытый PELIX (новые JS/CSS читаются при загрузке) и вручную проверить перетаскивание/масштаб/сброс на реальном профиле.
2. Пересобрать `dist/` и установщик перед релизом (`scripts\package.ps1` → `scripts\build-installer.ps1`).

---

## Исправления UI: кнопка «+» после вкладок и выбор поисковика — 2026-12-26 (предыдущая)

**Статус:** готово и проверено (unit 79/79, E2E 32/32). Реальный профиль `%APPDATA%\PELIX` не затрагивался.

### Что сделано

- **Кнопка «+» (новая вкладка)** теперь идёт сразу после последней вкладки, а не у правого края: `.tabstrip` больше не растягивается (`flex: 0 1 auto`), а блок «+ Окно» прижат к правому краю (`margin-left: auto`). При переполнении ленты «+» остаётся сразу после прокручиваемой области вкладок перед «+ Окно».
- **Выбор поисковой системы на новой вкладке**: выпадающий список `#ntEngMenu` рисовался под плитками (плитки создают stacking context через `isolation: isolate`/анимацию), поэтому реальные клики попадали в плитки, а не в пункты списка. Поднят слой поиска: `.nt-search-wrap { z-index: 15 }`. Теперь клики по «Яндекс», Bing, DuckDuckGo и т.д. работают и меняют движок/плейсхолдер.
- **Тесты:** E2E дополнен проверками: пункт меню поисковика реально находится в точке клика (`elementFromPoint`), «+» стоит вплотную к последней вкладке, «+ Окно» прижато к правому краю.

### Проверено в этой итерации

| Проверка | Команда | Результат |
|---|---|---|
| Юнит-тесты | `node --test tests\unit\` | **79 / 79 PASS** |
| E2E (реальный Electron, изолированный профиль) | `node tests\e2e.js` | **32 / 32 PASS** (`test-results/e2e-latest.log`) |

### Следующая задача

1. Перезапустить открытый PELIX (CSS chrome/внутренних страниц читается при загрузке) и визуально проверить кнопку «+» и выбор поисковика.
2. Пересобрать `dist/` и установщик перед релизом.

---

## Game Mode всегда включён и очистка UI нагрузки — итерация 2026-12-26 (предыдущая)

**Статус:** готово и покрыто тестами (unit 79/79, E2E 32/32; два E2E-чека удалены вместе с UI — страница `pelix://monitor/` и виджет «Игровой режим»). Реальный профиль `%APPDATA%\PELIX` не затрагивался (E2E работает на изолированном `--pelix-userdata`).

### Что сделано

- **Game Mode всегда включён** (`main/game-mode.js`): `enabled` всегда `true`, `toggleManual`/`setManualProfile` удалены, `autoDetect`/`behavior` и `modules.gameMode` убраны из дефолтов (`main/constants.js`). Watcher запускается безусловно и следит за привязками процессов; профиль переключается, фоновые вкладки засыпают, обои ставятся на паузу, уведомления приостанавливаются. Внутренние вызовы `game.setManual`/`game.state` оставлены (используются паузой обоев на новой вкладке и E2E).
- **Исправлено авто-открытие/сворачивание окна браузера при выходе из игры:** из `game-mode.js` удалены сворачивание/восстановление окон и связанные настройки; `_exit()` больше не трогает окна и ничего не разворачивает. Удалён HUD overlay, который мог появляться/исчезать поверх игры.
- **Удалены UI-поверхности нагрузки и Game Mode:**
  - страница `pelix://monitor/` (`renderer/internal/monitor.html|js`, `INTERNAL_PAGES`, IPC `monitor.*`, пункт бокового меню/меню и горячая клавиша `monitor`);
  - виджеты правой колонки новой вкладки «Мониторинг системы» и «Игровой режим», сам блок `#ntWidgets` и переключатель `showWidgets`; рейка новой вкладки сократилась до 5 основных + 2 нижних кнопок; `monitor` убран из `newtab-model`/`newtab-layout`/дефолтов;
  - вкладки настроек «Производительность» и «Игровой режим», связанные IPC (`perf.setProfile`, `perf.updateCustom`, `perf.sleepTab`, `game.setManualProfile`) и хоткеи `gameMode`/`gameHud`;
  - кнопки тулбара `game`/`monitor`/`perf` (модель, рендер, редактор, миграция старых раскладок), `flagGame`/`perf-chip` в chrome;
  - HUD overlay (`renderer/overlay/overlay.js|css`: `startHud`/`stopHud`/`buildHud`, `hud:cmd`, `hudMonitor` и все `kind:'hud'` ветки в `controller.js`).
- **Оставлено осознанно:** сервисы `main/game-mode.js`, `main/performance.js`, `main/system-monitor.js`; звуковые события Game Mode (`gameOn`/`gameOff`) и баннер-примечание группы «Игровой режим» в настройках звуков; локали `perf.*`, `newtab.monCpu/Ram/Gpu`, `sounds.groups.game` и ключи `hud.*` (проверяются `tests/unit/i18n.test.js`); `.mon-status` CSS используется настройками приватности.
- **Тесты:** обновлены `tests/unit/toolbar.test.js`, `tests/unit/newtab.test.js` и `tests/e2e.js` (убраны проверки виджетов/монитора/perf-chip, обновлены раскладки рейки и тулбара).

### Проверено в этой итерации

| Проверка | Команда | Результат |
|---|---|---|
| Юнит-тесты | `node --test tests\unit\` | **79 / 79 PASS** |
| E2E (реальный Electron, изолированный профиль) | `node tests/e2e.js` | **32 / 32 PASS** (`test-results/e2e-latest.log`) |

### Что осталось / Known issues

- **Выход из игры без открытия/разворачивания окна PELIX** нужно проверить вручную с реальной полноэкранной игрой и `Pelix.GameWatcher.exe`: E2E покрывает паузу обоев в Game Mode, а отсутствие minimize/restore в `_exit()` подтверждено кодом.
- **Локали** содержат неиспользуемые ключи `perf.*`, `newtab.monCpu/Ram/Gpu`, `hud.*` — оставлены для паритета ru/en и `tests/unit/i18n.test.js`; при желании чистятся отдельным этапом вместе с тестом.
- **SystemMonitor** не имеет UI-потребителей (виджеты/страница удалены); сервис оставлен для `performance.js` (`latest`), helper не запускается без активных consumer'ов.
- **`dist/`** не пересобирался (менялись исходники UI/main); перед релизом — `scripts/package.ps1` → `scripts/build-installer.ps1`.

### Следующая задача

1. Ручная проверка с реальной игрой: вход в Game Mode (профиль/сон/пауза обоев/уведомления) и выход без открытия/разворачивания/сворачивания окна PELIX.
2. Пересобрать `dist/` и установщик, прогнать E2E упакованной сборки (`$env:PELIX_EXE = 'dist\PELIX-win32-x64\PELIX.exe'`).
3. Дальнейшие задачи — из предыдущих разделов ниже.

---

## Кастомизация в стиле Opera GX: GX Minimal, Easy Setup, темы и курсоры — итерация 2026-12-26 (предыдущая)

**Статус:** готово и покрыто тестами (unit 79/79, E2E 34/34). Реальный профиль `%APPDATA%\PELIX` не затрагивался (E2E работает на изолированном `--pelix-userdata`).

### Что сделано

- **Пресеты оформления** (`renderer/shared/gx-presets.js`, `window.PGPresets`): 7 готовых тем, включая **GX Minimal** (красно-чёрная палитра, квадратные вкладки, компактная плотность, radius 2, свечение 0.7, blur off, обои `carbon-pulse`). Пресет — полный патч оформления (палитра + форма вкладок + плотность + обои), общий для настроек, Easy Setup и юнит-тестов.
- **«Быстрая настройка» / Easy Setup** (меню → «Быстрая настройка», overlay kind `setup`, popover 392×720 справа): 7 пресетов, 6 акцентов, плотность, стиль вкладок, 6 переключателей (панель закладок, музыкальная полоса, боковая панель, вертикальные вкладки, свечение, размытие), 9 обоев (без обоев, 4 встроенных, 4 живых), «Сбросить» и «Все настройки» → `pelix://settings/#appearance`. Изменения применяются сразу через `setup:apply` → `applyAppearancePatch` (`main/theme-codec.js`, белый список патчей).
- **Библиотека «Мои темы»** (Настройки → Оформление): сохранить текущую тему под именем (повторное имя перезаписывает запись), применить, удалить (с подтверждением), экспорт/импорт `.pelix-theme.json`. Валидация в `main/theme-codec.js`, лимит 30 тем, IPC `theme.save/apply/remove/export/import` в `main/ipc-internal.js`.
- **Темы курсоров** (`renderer/shared/cursors.js`, `window.PGCursors`): «Системный», 4 встроенных SVG-курсора (`gx`, `blade`, `dot`, `cross`), импортированные `.cur/.ani/.png` из `media/cursors` профиля (через `pelix-media://`), удаление файла. Выбор хранится в `personalization.cursor` и применяется к chrome/overlay/внутренним страницам через `--pelix-cursor` и `body.pelix-cur`; CSP внутренних страниц расширены `pelix-media:`.
- **i18n:** новые ключи в `locales/ru.json` и `locales/en.json` (одинаковая структура и плейсхолдеры, проверяется `tests/unit/i18n.test.js`).
- **Тесты:** `tests/unit/themes.test.js` (валидаторы тем/патчей/бандлов, пресеты, курсоры, локали, статическая проводка); E2E +6 проверок (итого 34): рендер «Моих тем» и курсоров, save/apply/overwrite/delete, встроенный и кастомный курсор с удалением, Easy Setup (открытие/рендер, живое применение пресета/акцента/плотности/формы/свечения/обоев/сброса, переход «Все настройки»). Скриншоты: `test-results/easy-setup.png`, `settings-cursor.png`, `settings-themes.png`.

### Проверено в этой итерации

| Проверка | Команда | Результат |
|---|---|---|
| Юнит-тесты | `node --test tests\unit\` | **79 / 79 PASS** |
| E2E (реальный Electron, изолированный профиль) | `node tests\e2e.js` | **34 / 34 PASS** (`test-results/e2e-latest.log`) |

### Что осталось / Known issues

- **Экспорт/импорт `.pelix-theme.json` и импорт курсоров** используют нативные диалоги и в headless E2E не кликаются; сериализация/валидация покрыта юнит-тестами, диалоги — ручная проверка.
- **Превью импортированных `.cur/.ani`** в плитке показывается иконкой мыши (Chromium не рендерит `.cur/.ani` в `<img>`/CSS), сам указатель при этом применяется системой. `.png`-курсоры видны как картинка.
- **Курсор** применяется к chrome/overlay/внутренним страницам и не инъектируется в произвольные сайты (см. `docs/LIMITATIONS.md` п.13).
- **Установщик и `dist/`** в этой итерации не пересобирались (менялись исходники UI/main); перед релизом — `scripts/package.ps1` → `scripts/build-installer.ps1`.
- Ручная проверка на реальном профиле (внешний вид GX Minimal, реальные `.cur/.ani`-файлы, импорт/экспорт тем) — по-прежнему за пользователем.

### Следующая задача

1. Ручная проверка на реальном профиле: пресет GX Minimal, Easy Setup, импорт/экспорт тем и курсоров; при необходимости — правки палитры/размеров.
2. Пересобрать `dist/` и установщик, прогнать E2E упакованной сборки (`$env:PELIX_EXE = 'dist\PELIX-win32-x64\PELIX.exe'`).
3. Дальнейшие задачи — из раздела «Оптимизация основного PELIX» ниже (Chromium 159 по-прежнему `[BLOCKED]`).

---

## Оптимизация основного PELIX (Electron) — итерация 2026-12-26 (предыдущая)

**Статус:** основной продукт остаётся на Electron 45.8.2 (Chromium 156) — переписывания на Chromium 159 не было и оно по-прежнему заблокировано (см. раздел ниже). Выполнена оптимизация Electron-версии: idle CPU снижен с 37,2 % до 0,2 % ядра, Σ WS в tabs10 — с 1469,1 до 484,9 МБ, процессов 18 → 6; по медианам память на уровне или ниже Chrome 159 на том же стенде.

### Что сделано

- **Устранён простой ~37 % ядра:** причина — бесконечные фоновые CSS-анимации chrome UI (`chPlayGlow` с `box-shadow` на всегда видимой `.mbtn.play`, `chSvcPulse`, `chOmniGlow`, `gamePulse`, свечение линии/бренда/активной вкладки). Убраны/заменены статическим свечением в `renderer/chrome/chrome.css`; спиннеры загрузки, eq во время музыки и тосты сохранены. CDP-замер: GPU-процесс ~43 % → ~1 %, UI-renderer ~20 % → ~0,1 %; idle CPU в бенчмарке 37,2 % → 0,2 % (idle) и 36,0 % → 0,6 % (tabs10).
- **`process-per-site`** (`main/main.js`): один renderer на сайт (scheme + host) в пределах storage partition. 10 same-site вкладок делят один content-renderer; другие сайты, профили и приватные окна — отдельные процессы. Процессов в tabs10: 18 → 6, Σ WS 1469,1 → 484,9 МБ.
- **Overlay на origin chrome:** `pelix://chrome/overlay.html` и `pelix://chrome/ov/…` (`main/protocols.js`, `main/controller.js`, `renderer/overlay/index.html`). Chrome-панель, side-панель и overlay теперь один site `pelix://chrome` и один UI-renderer вместо отдельного постоянного процесса overlay.
- **Хелперы без `conhost.exe`:** `Pelix.GameWatcher.exe` и `Pelix.SysHelper.exe` собраны `/target:winexe` (`scripts/build-helpers.ps1`, `helpers/*.cs`), UTF-8 через `StreamWriter` на stdio-пайпах. Убрало ~10,7 МБ WS / 6,3 МБ private и процесс conhost на каждый хелпер; парсинг JSON и чистое завершение проверены.
- **Замеры (`tests/perf/bench.js --rounds=3 --apps=electron --scenarios=idle,tabs10`, 6 запусков, все `gracefulExit=true`):** медианы idle/tabs10 — startup 226/240 мс, процессов 6/6, Σ WS 442,2/484,9 МБ, Σ private 346,1/401,3 МБ, idle CPU 0,2 %/0,6 %. Chrome 159 (тот же стенд, из §3 `PERFORMANCE_BASELINE.md`): 324/333 мс, 11/11 процессов, 539,6/560,6 МБ Σ WS, 347,2/380,6 МБ private, 1,2 %/1,8 %. Сырой JSON: `test-results/perf/bench-2026-12-26T02-56-25-379Z.json`, лог: `test-results/perf/bench-opt-electron.log`.
- **Документация:** `PERFORMANCE_BASELINE.md` §8, `PERFORMANCE_ROADMAP.md` (P0), `docs/ARCHITECTURE.md` (процессная модель и origin overlay), `TASKS.md`.

### Проверено в этой итерации

| Проверка | Команда | Результат |
|---|---|---|
| Юнит-тесты | `node --test tests\unit\` | **64 / 64 PASS** |
| E2E (реальный Electron, изолированный профиль) | `node tests\e2e.js` | **28 / 28 PASS** (`test-results/e2e-opt.log`) |
| Бенчмарк Electron, 3 раунда × 2 сценария | `node tests\perf\bench.js --rounds=3 --apps=electron --scenarios=idle,tabs10` | 6/6 ok, `gracefulExit=true`, числа выше |
| Проверка хелперов | stdio-пайпы, UTF-8 JSON, exit 0, 0 `conhost.exe` | PASS |
| Process-per-site | 10 same-site вкладок → 1 content-renderer; UI-target’ы chrome/side/overlay → 1 renderer | PASS |

### Что осталось / Known issues

- **Оговорка по памяти:** Σ private `gpu-process` на этом стенде колеблется между запусками (~79–185 МБ); в официальном 3-раундовом прогоне Σ private на уровне Chrome (346,1 против 347,2 МБ в idle, 401,3 против 380,6 МБ в tabs10), но причина колебаний не локализована. Использовать медианы, а не одиночные прогоны.
- **`tabs10` — 10 вкладок одного origin.** Для разных сайтов `process-per-site` создаёт отдельные renderer’ы (как Chrome); выигрыш — за счёт same-site вкладок и отсутствия постоянного процесса overlay. Вкладки одного сайта делят main thread/event loop.
- **Полная сборка Chromium 159 по-прежнему заблокирована** на этой машине (см. раздел ниже); PELIX остаётся Electron-приложением, это не миграция на Chromium 159.
- Ручные проверки на живых сервисах (игры/GameWatcher/HUD, музыка, расширения, приватные окна, перевод, Defender, прокси и т. п.) в этой итерации не выполнялись — только автоматические unit/E2E/bench.
- Необязательные дальнейшие шаги: ленивое создание скрытого `sideView`, дальнейшее снижение private памяти GPU/сети, профилирование на разных сайтах.

### Следующая задача

1. Перепроверить оптимизацию на реальном профиле пользователя (наблюдение за RAM/CPU, разные сайты, много вкладок) без изменения `%APPDATA%\PELIX` тестами.
2. При желании — ленивое создание `sideView` и/или разбор колебаний private-памяти GPU; критерии — не хуже текущих медиан и полный проход unit/E2E.
3. Параллельно — полная сборка Chromium 159 на подходящем хосте по `MIGRATION_PLAN.md` / `CHROMIUM_ARCHITECTURE_AUDIT.md` §5; до этого не заявлять, что PELIX переписан на Chromium 159.
4. После значимых шагов: тесты → `TASKS.md`/`docs/HANDOFF.md` → коммит. Реальные данные `%APPDATA%\PELIX` не изменять.

---

## Миграция на Chromium — итерация 2026-12-26 (предыдущая)

**Статус:** аудит, документация, замеры производительности, проверочный прототип на CEF 158 и его отдельный установщик готовы. **Полный Chromium 159 из исходников на этой машине НЕ собран** (нет MSVC/Windows SDK и прав администратора, 4 ядра/32 ГБ; см. `CHROMIUM_ARCHITECTURE_AUDIT.md` §5). Прототип — временный стенд, **не** конечная архитектура и не релиз (нет оригинального UI/функций PELIX, sandbox отключён CefSharp).

### Что сделано

- **Документы в корне:** `CHROMIUM_ARCHITECTURE_AUDIT.md` (текущая архитектура, целевая, пин Chromium **159.0.8154.113**, branch position 1739869, commit `d5259508ce2741a8a95a777bc5322901f84ffbf2`; baseline Electron 45.8.2 = Chromium 156.0.8078.159; блокеры сборки), `CURRENT_FEATURES_INVENTORY.md` (честные статусы: unit/E2E/код/ручное), `MIGRATION_PLAN.md` (этапы 0–7, `//pelix/*`, IPC→Mojo, оценка 12–20 чел.-мес.), `PERFORMANCE_BASELINE.md`, `PERFORMANCE_ROADMAP.md`, `SECURITY_AUDIT.md` (F-01…F-09), `MIGRATION_RISKS.md` (R-01…R-20 + чек-лист приёмки).
- **Проверочный прототип** (коммит `bb207ab`): `prototype/Pelix.ChromiumProto` — C# WinForms net462 x64 + CefSharp.WinForms 158.0.70 / CEF 158.0.7 (Chromium 158.0.8127.108): окно PELIX, вкладки, омнибокс, профили (`profiles.json`), сессия (`session.json`), приватный режим, GPU. `tests/prototype/proto-smoke.js` — **45/45 PASS**. Данные — в `%APPDATA%\PELIX-Chromium` или `--userdata`; `%APPDATA%\PELIX` не затрагивается.
- **Безопасность прототипа:** CefSharp 158.0.70 принудительно ставит `no_sandbox = true`; подтверждено командными строками всех субпроцессов (`--no-sandbox`). Прототип нельзя поставлять пользователям и не рекомендуется использовать для повседневного просмотра (F-03).
- **Inno Setup 7.1.1** установлен per-user в `.tools\InnoSetup` (официальный `innosetup-7.1.1-x64.exe` из GitHub-релиза `jrsoftware/issrc`, подпись Pyrsys B.V. действительна, SHA-256 `8a5a6711c3766a6e5fb74f280ba0e3551e719ce94538d901fdbd1f8f9920b3f0`). Старые `installer/pelix.iss` и `scripts/build-installer.ps1` не изменялись.
- **Установщик прототипа** (per-user, отдельный AppId, без автозапуска): `prototype/installer/pelix-proto.iss` + `prototype/build-installer.ps1` → `prototype/dist/installer/PELIX-ChromiumPrototype-Setup-0.1.0.exe` (**142,7 МБ**, SHA-256 `4eefa830cdf04a02886b4e0fef433c3895f9df60e78d1e84c086b67936162fe7`; в git не коммитится — `prototype/**/dist/` в `.gitignore`). Ставит в `%LOCALAPPDATA%\Programs\PELIX-ChromiumProto`, показывает предупреждение о прототипе и отключённом sandbox, при интерактивном удалении предлагает удалить только `%APPDATA%\PELIX-Chromium`.
- **Smoke установщика:** `tests/prototype/installer-smoke.ps1` — **15/15 PASS**: тихая установка (код 0) → 253 файла / 459,3 МБ, запись HKCU, нет автозапуска → запуск установленного exe с изолированным `--userdata` → окно «Новая вкладка — PELIX» 1280×800, 6 субпроцессов CEF → штатное закрытие (код 0), нет процессов-сирот → тихое удаление: каталог и запись HKCU удалены → содержимое `%APPDATA%\PELIX` и `%LOCALAPPDATA%\Programs\PELIX` до/после совпало. Лог: `test-results/proto-installer/smoke.log` (не коммитится).
- **Замеры (`tests/perf/bench.js --rounds=3`, 18 запусков, все `gracefulExit=true`):** медианы idle/tabs10 — Electron: 247/234 мс startup, 9/18 процессов, Σ WS 605,0/1469,1 МБ, private 349,4/611,9 МБ, CPU **37,2 %/36,0 %** одного ядра; CEF-прототип: 493/527 мс, 7/16 процессов, 422,2/1040,8 МБ Σ WS, 321,2/716,2 МБ private, CPU 2,2 %/4,4 %; Chrome 159: 324/333 мс, 11/11 процессов, 539,6/560,6 МБ Σ WS, 347,2/380,6 МБ private, CPU 1,2 %/1,8 %. Сырой JSON: `test-results/perf/bench-2026-12-26T02-11-32-340Z.json`. Startup измерен до первого CDP page-target (не до интерактивного окна). Причина ~37 % CPU Electron в простое не профилировалась — главный кандидат на P0-оптимизацию.
- **Тесты baseline перепроверены:** `node --test tests\unit\` — **64/64 PASS** (defaults 5, i18n 6, music 35, newtab 8, session-store 2, toolbar 8); `node tests\e2e.js` — **28/28 PASS**. Числа «56/56» и «24/24» в старой части этого файла и в `TASKS.md` устарели; i18n-ключей 1256×2 (не 1233).

### Проверено в этой итерации

| Проверка | Команда | Результат |
|---|---|---|
| Юнит-тесты baseline | `node --test tests\unit\` | **64 / 64 PASS** |
| E2E baseline (реальный Electron, изолированный профиль) | `node tests\e2e.js` | **28 / 28 PASS** |
| Smoke прототипа CEF 158 | `node tests\prototype\proto-smoke.js` | **45 / 45 PASS** |
| Smoke установщика прототипа | `powershell -NoProfile -ExecutionPolicy Bypass -File tests\prototype\installer-smoke.ps1` | **15 / 15 PASS** |
| Бенчмарк Electron / прототип / Chrome | `node tests\perf\bench.js --rounds=3` | 18 запусков, медианы в `PERFORMANCE_BASELINE.md` |
| Командные строки субпроцессов CEF | `Get-CimInstance Win32_Process` (gpu-process, utility ×2, renderer ×3) | все с `--no-sandbox` (F-03) |

### Что осталось /Known issues

- **Полный Chromium 159 не собран** — [BLOCKED] на этой машине (нет MSVC/Windows SDK, прав администратора; 4 ядра/32 ГБ). Нужен отдельный хост (16+ ядер, 64 ГБ, 300+ ГБ SSD, админ) и выполнение `MIGRATION_PLAN.md` этапов 1–7; цели производительности в `PERFORMANCE_ROADMAP.md` — прогноз, не факт.
- ~~**Старый PELIX в простое потребляет ~37 % одного ядра**~~ — **решено в итерации оптимизации Electron выше** (причина: бесконечные CSS-анимации chrome UI; idle CPU 37,2 % → 0,2 %).
- **Прототип нельзя выпускать:** sandbox отключён, нет оригинального UI и почти всех функций, Chromium 158 < 159, тексты захардкожены.
- Ручные проверки на живых сервисах (игры/GameWatcher/HUD, VK/Spotify/YouTube Music/Яндекс, PiP, расширения CWS и приватные окна с ними, перевод, Defender, прокси, уведомления, разрешения, автозаполнение паролей, реальный краш renderer, утечки) не выполнялись.
- Находки безопасности legacy: F-01 (нет проверки CRX3-подписи), F-02 (манифест обновлений без отдельной подписи), F-04 (роль IPC по `tab.url`), F-05 (`scryptSync` в main), F-06 (Electron 45.8.2 = Chromium 156 против пина 159).
- В репозитории остаётся некоммитируемым `test-results/` (JSON бенчмарка, логи установщика), `.tools/` и `prototype/**/dist|bin|obj`.

### Следующая задача

1. Прочитать `MIGRATION_PLAN.md` и `CHROMIUM_ARCHITECTURE_AUDIT.md` §5; на подходящем хосте собрать Chromium 159.0.8154.113 (или актуальный stable на дату сборки) и зафиксировать эталон пустого окна.
2. Параллельно на текущей машине: P0 — профилировать простой Electron (~37 % ядра) и устранить причину (польза пользователям legacy-версии немедленно); P2 — закрыть F-01/F-02/F-04/F-05 в legacy-коде.
3. Не выдавать прототип за релиз и не запускать его без явного согласия пользователя (появляются окна поверх рабочего стола, фокус перехватывается).
4. После значимых шагов: тесты → `TASKS.md`/`docs/HANDOFF.md` → коммит. Реальные данные `%APPDATA%\PELIX` не изменять.

---

## Предыдущая итерация 2026-12-25 — настройка панели кнопок

- **Модель и валидатор**: `renderer/shared/toolbar-model.js` (`window.PGToolbar`) — единый реестр кнопок, зоны, дефолты, допустимые размеры 24–48 px (по умолчанию 32), санитизация и `normalize/sizeOf/isHidden`; `main/toolbar-layout.js` — main-валидатор для `toolbar.layout` (`saveLayout/resetLayout/readLayout/normalizeLayout`), пишет в настройки только изменившиеся ключи. Реестр: левая зона `back, forward, reload, home`; правая — `sidebar, music, game, screenshot, downloads, extensions, monitor, history, bookmarks, passwords, translate, split, menu, perf` (по умолчанию видны первые 8 + `menu` и `perf`, скрыты 5: `history, bookmarks, passwords, translate, split`).
- **Настройки профиля**: `layout.toolbarLeft`, `layout.toolbarItems`, `layout.toolbarSizes` (индивидуальные размеры), `layout.toolbarSize` (общий), `layout.toolbarLayoutVersion: 2`. Чип производительности стал обычной кнопкой панели (можно двигать, менять размер, скрывать); для старых профилей без версии `perf` дописывается в конец правой зоны и сохраняется один раз — намеренно скрытый `perf` после миграции не возвращается (фикс: `readLayout` теперь передаёт версию в `normalizeLayout`).
- **Правка прямо на панели**: ПКМ по панели → `toolbar.menu` (Настроить кнопки панели / Сбросить панель по умолчанию / Настройки панели…), либо кнопка «Редактировать на панели» в настройках (`toolbar.edit`). В режиме правки: перетаскивание кнопок внутри и между зонами, ручки размера (тянуть за угол, кламп 24–48), крестик «×» на кнопке, панель `#tbEditBar` с подсказкой, выбранной кнопкой, «−/+», скрытием, чипами скрытых кнопок для возврата, «Сбросить» и «Готово»; Esc выходит из режима, обычные действия кнопок приостановлены. Высота панели подстраивается под максимальную видимую кнопку (`reportHeight` → `ui.chromeHeight`).
- **Исправленные баги**: (1) порядок левых кнопок сохранялся, но `renderToolbar()` не переставлял DOM-узлы `#tbLeft` — теперь кнопки переставляются через `appendChild` в порядке `layout.left`, скрытые убираются из потока; (2) скрытые левые кнопки оставались в DOM и сдвигали индекс drop-цели — `tbDropTarget` и подсветка drag&drop их игнорируют; (3) `readLayout` терял `toolbarLayoutVersion` и каждый раз добавлял `perf`; (4) `perf` был вне реестра и не редактировался.
- **Настройки → Раскладка → Кнопки панели**: WYSIWYG-предпросмотр панели (левая зона, адресная строка, правая зона), drag&drop, клик для выбора и инспектор с ползунком размера 24–48, сброс индивидуального размера, скрытие, список «Скрытые кнопки», глобальный ползунок «Размер всех кнопок», «Сбросить панель» (тост) и «Редактировать на панели» (тост). Все изменения идут через `toolbar.layout`, сразу синхронизируются с chrome и сохраняются в профиле.
- **Локализация**: новые ключи `toolbar.edit*`, `toolbar.add`, `toolbar.perf`, `toolbar.menuReset`, `toolbar.menuSettings`, `settings.tbx*` в `locales/ru.json` и `locales/en.json`; старые ключи `settings.tbFixed/tbUp/tbDown/tbRemove/tbHidden` удалены как неиспользуемые. Зашитых строк в JS/HTML нет.
- **Тесты**: новый `tests/unit/toolbar.test.js` (8 тестов: дефолты, паритет модели и main-валидатора, санитизация/клампы, сохранение только изменённых ключей, no-op, миграция старых раскладок, чтение версии и скрытие `perf`, наличие хостов редактора в chrome/settings). `tests/e2e.js` расширен блоком из 5 проверок с подключением к chrome-target: дефолты панели; применение `toolbar.layout` (порядок, размеры, скрытие, высота панели); режим правки на панели (выбор, ±1 px, скрытие, возврат, drag&drop левой зоны, resize ручкой до 48 px, сброс, «Готово»); WYSIWYG-редактор в настройках (порядок, ползунок, скрытие/возврат, drag&drop, «Редактировать на панели», сброс с синхронизацией chrome, выход из режима); отсутствие ошибок консоли.
- **Проверка сохранения между запусками** (CDP-пробник, изолированный `--pelix-userdata`): сохранили `left: ['back','home']`, `right: ['music','menu']`, `sizes: {music: 40}`, `size: 34` → панель 34/34/40/34 px, высота 50; в `profiles/<id>/settings.json` записаны `toolbarLeft/toolbarItems/toolbarSizes/toolbarSize/toolbarLayoutVersion: 2`; после перезапуска панель восстановилась без ошибок; `reset` вернул 13 кнопок по умолчанию (высота 42). ПКМ-меню панели открывается с тремя пунктами, «Настроить кнопки панели» включает режим правки на chrome.
- **Надёжность E2E**: `navigate()` теперь вызывает `Page.bringToFront` (окно могло остаться свёрнутым/скрытым после проверки Game Mode, а скрытый renderer замораживает таймеры и `await`-выражения), у CDP-вызовов страницы и chrome-target появился таймаут 30 с — вместо бесконечного зависания шаг падает с понятной ошибкой.
- **Сборки**: `scripts\package.ps1` → `dist\PELIX-win32-x64` (362.4 МБ); `scripts\build-installer.ps1` → `dist\installer\PELIX-Setup-1.0.0.exe` (113.9 МБ). Перед сборкой был закрыт зависший экземпляр `PELIX.exe` из `dist` (запуск 17:16, без окна, вероятно остался от прошлой проверки); реальный `%APPDATA%\PELIX` не изменялся.

## Предыдущая пострелизная итерация (вошла в коммит `fcf10aa`)

- **Музыка / VK**: `main/music.js` под актуальную вёрстку VK (иконки классов, анонимный слайдер громкости, `mediaSession`, таймер), перемотка по прогресс-бару; юнит-тесты `tests/unit/music.test.js`.
- **Бренд и затмение**: векторный словесный знак PELIX (`renderer/shared/brand.js`, `brand.css`) на заставке, аккаунтах и новой вкладке; градиенты `userSpaceOnUse` (исправлена буква «I»); маленький «зрачок» затмения с короной и лучами, не перекрывает слово.
- **Заставка и аккаунты**: `main/splash.js`, `main/accounts.js` и их renderer/preload; `--splash`, `--accounts`, «Гость» = приватный режим, «Запомнить выбор»; CSP заставки/аккаунтов разрешает инлайн-стили.
- **Chrome**: кастомные кнопки окна, «+» новая вкладка, меню «+ Окно» со списком окон; удалены слоганы.
- **Звуки интерфейса**: 9 WAV-событий (`renderer/shared/sounds.js`, `assets/sounds/`), настройки `sounds.*`, цепочка `WindowManager.broadcastSound` → chrome, учёт модуля, `privacy.notificationSound`, Game Mode; системное уведомление silent.
- **Обои**: 4 живые Canvas-сцены (`renderer/shared/live-walls.js`, превью в настройках, FPS 30/60, пауза в скрытой вкладке/Game Mode/при выключенных модулях) и видео-обои MP4/WebM/M4V до 200 МБ.

## Проверено

| Проверка | Команда | Результат |
|---|---|---|
| Юнит-тесты | `node --test tests\unit\` | **56 / 56 PASS** (включая 8 тестов `toolbar.test.js`) |
| E2E исходников (реальный Electron, изолированный профиль) | `node tests\e2e.js` | **24 / 24 PASS** (включая 5 проверок панели кнопок) |
| E2E упакованной сборки | `PELIX_EXE=dist\PELIX-win32-x64\PELIX.exe node tests\e2e.js` | **24 / 24 PASS** |
| i18n | `node scripts\extract-i18n.js` | used=954, ru=en=1233, missingRu=0, missingEn=0, placeholderMismatches=0, unusedRu=45 |
| Сохранение раскладки панели | CDP-пробник, 2 запуска с одним `--pelix-userdata` | порядок/размеры/скрытый `perf` восстановлены; `reset` → 13 кнопок по умолчанию; 0 ошибок консоли |
| Контекстное меню панели | CDP chrome + overlay | 3 пункта меню; «Настроить кнопки панели» включает режим правки на chrome |
| Упаковка | `scripts\package.ps1` | `dist\PELIX-win32-x64`, 362.4 МБ |
| Установщик | `scripts\build-installer.ps1` | `dist\installer\PELIX-Setup-1.0.0.exe`, 113.9 МБ |

Оригинал логотипа `assets/brand/original/pelix-logo-original.png` не изменялся. Реальный `%APPDATA%\PELIX` и установленная копия в `%LOCALAPPDATA%\Programs\PELIX` не перезаписывались: пересобраны портативная сборка и установщик; для обновления установленной копии нужно запустить новый `dist\installer\PELIX-Setup-1.0.0.exe` (per-user, данные сохраняются).

## Что осталось / ограничения

- Ручная проверка на живых сервисах: VK Музыка (перемотка и метаданные на реальном треке), реальная полноэкранная игра (GameWatcher/HUD), PiP, расширения из Chrome Web Store, перевод, Defender.
- Настройка панели не перемещает вкладки, адресную строку, кнопки окна и панель закладок; размеры кнопок ограничены 24–48 px (см. `docs/LIMITATIONS.md` п. 21).
- Замеры RAM/CPU в простое и под нагрузкой (особенно с живыми/видео-обоями) — отдельный прогон, этап 9 ROADMAP остаётся «частично».
- Установщик пересобран, но повторный цикл «тихая установка → запуск → удаление» в этой итерации не выполнялся (скрипт установщика не менялся).
- Визуальная оценка скриншотами не проводится по требованию пользователя; в переписку изображения не прикладывать.

## Следующая задача

1. Установить пересобранный `dist\installer\PELIX-Setup-1.0.0.exe` поверх текущей копии (или запускать `dist\PELIX-win32-x64\PELIX.exe`) и вручную проверить настройку панели кнопок: ПКМ по панели, перетаскивание, размеры, скрытие/возврат, сброс, редактор в «Настройки → Раскладка».
2. Снять профиль RAM/CPU с живыми обоями и без них, зафиксировать в `docs/QA-REPORT.md`.
3. При следующих правках: `node --test tests\unit\` → `node tests\e2e.js` → `scripts\package.ps1` → `scripts\build-installer.ps1` → E2E упакованной сборки → обновить TASKS/ROADMAP/HANDOFF → коммит.

## Полезные команды

```powershell
$node = '.tools\node\node-v26.15.1-win-x64'
& "$node\node.exe" --test tests\unit\
& "$node\node.exe" tests\e2e.js
$env:PELIX_EXE = 'dist\PELIX-win32-x64\PELIX.exe'; & "$node\node.exe" tests\e2e.js
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\package.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-installer.ps1
```

Локальные инструменты (`.tools\`), `node_modules\`, `dist\`, `test-results\` не коммитятся (см. `.gitignore`).
