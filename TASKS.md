# PELIX — TASKS

Легенда: `[x]` готово и проверено · `[~]` в разработке · `[ ]` ожидает · `[!]` реализовано, требует ручной проверки · `[-]` не реализовано/ограничение (см. `docs/LIMITATIONS.md`) · `[BLOCKED]` заблокировано.

Последнее обновление: 2026-12-26.

## Исследование и фундамент
- [x] Аудит окружения и инструментов.
- [x] Официальный логотип сохранён без изменений, SHA-256 зафиксирован.
- [x] Сравнение CEF/WebView2/Electron, выбор Electron 45.8.2.
- [x] Документация: TECH_RESEARCH, ARCHITECTURE, NETWORK, PRIVACY, LIMITATIONS.
- [x] Git-репозиторий, `.gitignore`, AGENTS.md, ROADMAP.md, TASKS.md.
- [x] Node.js 26.15.1, Electron 45.8.2, Inno Setup 7.1.1, csc установлены в `.tools`.
- [x] Варианты логотипа и иконки Windows (16…256, .ico).
- [x] Оригинальные обои, звуки, курсоры.
- [x] Native helpers: `Pelix.SysHelper.exe` (CPU/RAM/сеть/nvidia-smi), `Pelix.GameWatcher.exe` (Win32 fullscreen).
- [x] Новый арт обоев по умолчанию: `assets/wallpapers/crimson-eclipse.svg` → `crimson-abyss.png` + thumb (`scripts/render-wallpaper.js`, скрытая растеризация Electron).

## Ядро
- [x] `main.js`: жизненный цикл, userData `%APPDATA%\PELIX`, протоколы `pelix://` / `pelix-media://`, один экземпляр, полное завершение после закрытия окон.
- [x] Store (атомарный JSON, tmp + rename), i18n (ru/en, 1092+ ключа, одинаковый набор), настройки по умолчанию.
- [x] ProfileManager + ProfileContext, сессии профилей, переключение, приватные окна.
- [x] BaseWindow + chromeView + content WebContentsView + overlayView; `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` для chrome/overlay/internal.
- [x] chrome UI: бренд-блок PELIX, вкладки, тулбар, адресная строка, закладки, музыкальная полоса; оформление в красно-чёрном неоне по референсу.
- [x] overlay UI: подсказки, меню, модальные окна, разрешения, сохранение пароля, перевод выделения (Game HUD удалён).
- [x] TabManager: создание/закрытие/переключение/закрепление/дублирование/mute/сон/перетаскивание.
- [x] Навигация: URL/поиск, поисковики Google/Яндекс/Bing/DuckDuckGo/своя ПС, префиксы `!g !y !b !d`.
- [x] Внутренние страницы: newtab, settings, downloads, history, bookmarks, passwords, blocked, error (все рендерятся без ошибок в E2E; страница монитора удалена).
- [x] Вертикальные вкладки, группы (ручные + авто), рабочие пространства, Split View (2 панели).
- [!] Picture-in-Picture (`video.requestPictureInPicture()` с user gesture) — ручная проверка на видео.
- [x] Контекстные меню вкладок и страниц.

## Новая вкладка (редизайн по референсу)
- [x] Фон — полноэкранный красно-чёрный арт (затмение, красная луна, горы, тории, пагода, облака, частицы), `crimson-abyss` по умолчанию.
- [x] Левая рейка 64 px только с иконками (подписи скрыты визуально, доступны в tooltip/aria); home активен красным скруглённым квадратом.
- [x] Объединённая панель часов и погоды слева сверху: крупные часы, дата и день недели в две строки, погода при включённом модуле.
- [x] Центральный hero: восстановлен старый «глаз» PELIX (официальный `pelix://assets/brand/pelix-logo.png` как лицо, crimson-радужка/зрачок/блик, веки, лучи, кольца r1/r2, орбиты o1/o2, гало) над векторным словесным знаком PELIX (`renderer/shared/brand.js`); слоганы удалены из вёрстки и локалей.
- [x] Широкая скруглённая строка поиска с красной рамкой, выбором ПС, плейсхолдером «Поиск в {name}», кнопкой отправки.
- [x] Плитки 6×2: карточки с тонкой красной рамкой и свечением; бренд-иконки YouTube, Discord, Steam, Twitch, VK, Spotify, Яндекс, Google/Gmail, GitHub, Minecraft, Netflix, Wikipedia, Habr, Telegram, Ozon, Pikabu + fallback-буква; добавить/изменить/удалить/перетащить; форма (срез, скруглённые, прямоугольные, капсула) и размер (S/M/L) индивидуально и общим переключателем; общий масштаб плиток 70–140 %.
- [x] Новый дефолтный набор из 11 сайтов; однократная миграция нетронутого старого набора в существующих профилях (`main/profile.js`), пользовательские наборы не трогаются.
- [x] Широкая музыкальная панель внизу слева: обложка, трек/исполнитель, prev/play/pause/next, прогресс, громкость; пустое состояние с 4 сервисами.
- [x] Правая колонка виджетов и пункт «Монитор» в рейке удалены вместе с виджетами «Мониторинг системы» и «Игровой режим» (нагрузка и Game Mode не выводятся в UI).
- [-] Блок «Новости / RSS» из референса — запрещён разделом 34 ТЗ, не реализован (см. `docs/LIMITATIONS.md`).
- [x] Верхняя тонкая строка `.nt-top`: реальные чипы рабочих пространств, профиль, приватный бейдж.
- [x] Выпадающий список выбора поисковика на новой вкладке поднят над плитками (`z-index` у `.nt-search-wrap`), клики по пунктам срабатывают; кнопка «+» в ленте вкладок стоит сразу после последних вкладок, «+ Окно» прижата к правому краю.
- [x] Свободный редактор объектов новой вкладки: в режиме «Настроить новую вкладку» перетаскиваются и масштабируются все объекты (верхняя панель, часы, приветствие, дата, день недели, погода, глаз, надпись PELIX, поиск, музыка, плитки, «Добавить сайт»); масштаб уголком или кнопками `−`/`+`, сброс объекта и общий сброс; раскладка хранится в `layout.newtabFree` (санитайзер в main, лимиты ±4000 px / 0.4–3× / 200 ключей). E2E 34/34, unit 81/81.
- [-] Встроенный VPN (раздел 34 ТЗ; в Electron нет `chrome.proxy`) и автопрохождение капчи (обход антибот-защиты, внешние сервисы/скрытый трафик) — не реализованы, см. `docs/LIMITATIONS.md`.
- [x] Адаптивность: ≤1240 px — компактные отступы; ≤760 px — плитки в auto-fill; ≤740 px по высоте — компактнее hero/плитки; проверено метриками на 1440×900, 1280×760, 1920×1040 (без переполнений).

## Системы
- [x] Загрузки: очередь, пауза/возобновление/отмена/повтор, история, папка, Defender, Zone.Identifier.
- [x] Расширения: install folder/CRX/CWS ID, enable/disable/remove/update, permissions info, private-раздел; кнопки действий на панели (`action`/`browser_action`/`page_action`) и всплывающие окна `default_popup` (см. итерацию 2026-12-26 в конце).
- [x] Уведомления сайтов (перехват Notification/ServiceWorker), разрешения, глобальный выключатель, mute в Game Mode.
- [x] Пароли: vault scrypt+AES-GCM, мастер-пароль, autofill, сохранение, редактирование, удаление.
- [x] Перевод страницы/выделения, восстановление.
- [x] Горячие клавиши: действия, переназначение, отключение, конфликты, сброс.
- [x] Скриншот всей страницы (CDP) в выбранную папку.
- [x] Сессия/восстановление после сбоя, бэкапы по расписанию, ручные, восстановление; исправлен подсчёт вкладок в бэкапах-снапшотах (юнит-тест).
- [x] Обновления: клиент HTTPS-фида + SHA-256, changelog, «позже», версия; обновление расширений.
- [x] Очистка данных по категориям и периоду.
- [!] Автозапуск с Windows — намеренно отсутствует (см. AGENTS.md).

## Приватность и блокировка
- [x] Движок фильтров (EasyList/EasyPrivacy), кэш, обновление, статистика, косметические правила.
- [x] webRequest: блокировка, белый список, сайт-исключение, общий выключатель.
- [!] URLhaus: локальный список и страница блокировки работают; онлайн-обновление с 21.10.2026 недоступно (нужен Auth-Key abuse.ch) — сетевые запросы отключены, честное сообщение в настройках.
- [x] Политики cookies; permissions request/check; страница разрешений.
- [x] Приватные окна (in-memory / одноразовый persist при расширениях), очистка.

## Game Mode и производительность
- [x] Game Mode всегда включён и не отключается: `enabled` всегда true, настройки/модули его не выключают.
- [!] GameWatcher: автоматическое определение полноэкранных игр, привязки процессов к профилям, сон фоновых вкладок, пауза обоев и приостановка уведомлений; НЕ сворачивает и не восстанавливает окна браузера при входе/выходе из игры (требует ручной проверки с реальной игрой).
- [x] UI мониторинга и Game Mode удалён: вкладки настроек «Производительность»/«Игровой режим», виджеты правой колонки и страница `pelix://monitor/`, HUD overlay, пункты тулбара/меню/рейки и горячие клавиши `gameMode`/`gameHud`/`monitor`.
- [!] Adaptive Performance: профили, сон по времени/памяти, фоновое троттлинг (ручная проверка под нагрузкой).
- [x] SystemMonitor: helper и метрики браузера сохранены как внутренний сервис для Adaptive Performance; пользовательский UI монитора удалён.
- [x] Аппаратное ускорение: настройка с перезапуском, обработка child-process-gone.

## Персонализация
- [x] Темы: тёмная, светлая, AMOLED, редактор пользовательских тем, библиотека, preview.
- [x] Настройки раскладки: позиция вкладок, сайдбар, панель инструментов, плотность, масштаб, анимации, свечение, прозрачность.
- [x] Обои: встроенные изображения + импорт своих (PNG/JPG/WebP/GIF/BMP/AVIF и видео MP4/WebM/M4V до 200 МБ), удаление, затемнение.
- [x] Живые обои: 4 анимированные Canvas-сцены (`eclipse`, `mist`, `grid`, `ash`), галерея с LIVE-превью в настройках, частота 30/60 FPS, пауза в скрытой вкладке и в игровом режиме (`pauseWallpaper`), остановка при выключенном модуле «Обои»/«Анимации» или анимациях «выкл».
- [x] Звуки интерфейса: 9 коротких WAV-событий (клик, переключатели, вкладки/окна, уведомление, загрузка завершена, ошибка, вход/выход из Game Mode), общий выключатель, громкость, группы, прослушивание в настройках; учитываются модуль «Звуки», `privacy.notificationSound`, тишина в Game Mode; системное уведомление теперь silent (один звук, не двойной).
- [x] Стартовая страница: плитки, колонки, часы, дата, погода Open-Meteo (кэш 30 мин), рабочие пространства.
- [x] Библиотеки: анимации, звуки, курсоры (+ импорт/удаление), обои, эффекты.
- [x] Боковая панель: сайты add/remove/reorder, сворачивание, закрепление, открытие во вкладке.
- [x] Музыкальная панель: 4 сервиса, метаданные, управление, громкость.

## Доработка после релиза (итерация 2026-12-25)
- [x] Музыка/VK: переписан `main/music.js` под актуальную вёрстку VK (иконки классов, анонимный слайдер громкости, mediaSession-метаданные, таймер) + перемотка (seek) по прогресс-бару; юнит-тесты `tests/unit/music.test.js`.
- [x] Анимированный векторный словесный знак PELIX (`renderer/shared/brand.js`, `brand.css`) на заставке, выборе аккаунта и новой вкладке; исправлена невидимая буква «I» (градиенты `userSpaceOnUse`).
- [x] Нормальный «зрачок» затмения: маленький тёмный диск с яркой короной, лучи, орбиты и световой крест; на заставке размер и позиция вычисляются из прямоугольника словесного знака, диск не перекрывает PELIX; на новой вкладке уменьшены диск и блок затмения.
- [x] Анимированная заставка запуска (`--splash`, `--splash=first|quick`): прогресс этапов, приветствие при первом запуске, пропуск; `startup.splashSeen`.
- [x] Выбор аккаунта при запуске (`--accounts`): карточки профилей и «Гость» (приватный режим), создание аккаунта с цветом, «Запомнить выбор» (`rememberChoice`), пропуск при `--profile/--private/--url/--e2e`; CSP заставки и аккаунтов разрешает инлайн-стили (иначе блокировались переменные анимации букв).
- [x] Кастомные кнопки окна (свернуть/развернуть/закрыть) в chrome; меню «+ Окно» со списком открытых окон; кнопка «+» для новой вкладки.
- [x] Удалены слоганы из новой вкладки, заставки и локалей.
- [x] Настройки: карточка «Звуки интерфейса» (выключатель, громкость, группы, 9 кнопок прослушивания) и галерея живых обоев с анимированными превью, выбором FPS и LIVE-бейджами.
- [x] Полная настройка панели кнопок (как в играх): кнопки слева и справа от адресной строки можно перетаскивать и менять местами, менять размер (24–48 px, общий и индивидуальный), скрывать и возвращать (включая чип производительности), сбрасывать к значениям по умолчанию. Единый реестр `renderer/shared/toolbar-model.js` и main-валидатор `main/toolbar-layout.js` (санитизация, клампы, миграция старых раскладок с сохранением чипа производительности); настройки профиля `layout.toolbarLeft/toolbarItems/toolbarSizes/toolbarSize/toolbarLayoutVersion`. Два способа правки: прямо на панели (ПКМ по панели → «Настроить кнопки панели», ручки размера, крестики, панель скрытых кнопок, «Готово», Esc) и WYSIWYG-редактор в «Настройки → Раскладка → Кнопки панели» (drag&drop, инспектор размера, сброс, кнопка «Редактировать на панели»); изменения сразу применяются к окну браузера.

## Качество и релиз
- [x] Unit-тесты: 56/56 (`tests/unit/defaults.test.js`, `i18n.test.js`, `session-store.test.js`, `music.test.js`, `toolbar.test.js`).
- [x] E2E-тесты реального приложения: 24/24 (исходники и пересобранный `dist\PELIX-win32-x64\PELIX.exe`); добавлены проверки геометрии «зрачка» и слова, звуков, живых обоев (анимация, пауза в Game Mode, выключение модуля), галереи в настройках, а также полной настройки панели кнопок (chrome-target + редактор в настройках: порядок, размеры, скрытие/возврат, drag&drop, сброс, отсутствие ошибок консоли).
- [x] i18n `scripts/extract-i18n.js`: used=954, ru=en=1233, missingRu=0, missingEn=0, placeholderMismatches=0, unusedRu=45 (динамические префиксы учтены).
- [x] Проверка сохранения раскладки панели между запусками (CDP, изолированный профиль): `settings.json` профиля содержит `toolbarLeft/toolbarItems/toolbarSizes/toolbarSize/toolbarLayoutVersion`; после перезапуска панель восстанавливает порядок, размеры и скрытый чип производительности; сброс возвращает 13 кнопок по умолчанию; 0 ошибок консоли.
- [x] Проверка splash/accounts/новой вкладки через CDP без скриншотов: 0 ошибок консоли и CSP; геометрия диска и слова не пересекается.
- [x] Проверка звука по цепочке main → chrome: `gameOn`/`gameOff` доходят до chrome и воспроизводятся, снимок настроек синхронизируется.
- [x] Проверка вёрстки новой вкладки и chrome метриками DOM/CDP без скриншотов.
- [-] Визуальная проверка скриншотами — по требованию пользователя не выполняется (только DOM/CDP-метрики).
- [!] Замеры ресурсов, устранение утечек — требует отдельного прогона.
- [x] Сборка `@electron/packager`: `dist\PELIX-win32-x64`.
- [x] Inno Setup установщик per-user (`PrivilegesRequired=lowest`, `{localappdata}\Programs\PELIX`, без автозапуска, опция удаления данных): `dist\installer\PELIX-Setup-1.0.0.exe`.
- [x] Тест установки/запуска/удаления per-user (выполнен ранее на том же скрипте установщика).
- [x] README, INSTALL, QA-отчёт, HANDOFF.
- [x] i18n-ключи для новых элементов (`newtab.searchIn`, `ringCpu/Ram/Gpu`, `gameProfile`, условия погоды, `settings.blocklistAuthRequired`), `extract-i18n`: missing 0.

## Миграция на Chromium (итерация 2026-12-26)

> Примечание: строки выше про «Unit-тесты: 56/56» и «E2E: 24/24» устарели. Фактически на коммите `eff1a84`: **unit 64/64** (`tests/unit/*`: defaults 5, i18n 6, music 35, newtab 8, session-store 2, toolbar 8) и **E2E 28/28** (`tests/e2e.js`). Перепроверено в этой итерации.

- [x] Аудит архитектуры и пин версии: `CHROMIUM_ARCHITECTURE_AUDIT.md` (цель — Chromium **159.0.8154.113**, branch position 1739869, commit `d5259508ce2741a8a95a777bc5322901f84ffbf2`; baseline Electron 45.8.2 = Chromium 156.0.8078.159).
- [x] Инвентаризация функций: `CURRENT_FEATURES_INVENTORY.md` (все пункты baseline, статусы, перенос, расхождения docs/TASKS).
- [x] План миграции: `MIGRATION_PLAN.md` (этапы 0–7, структура `//pelix/*`, мосты IPC→Mojo, тестирование, оценка 12–20 чел.-мес.).
- [x] Аудит безопасности: `SECURITY_AUDIT.md` (F-01…F-09; sandbox прототипа CEF отключён CefSharp — F-03).
- [x] Реестр рисков и чек-лист приёмки: `MIGRATION_RISKS.md`.
- [x] Замеры производительности: `PERFORMANCE_BASELINE.md`, план — `PERFORMANCE_ROADMAP.md`; инструмент `tests/perf/bench.js` (+ `proc-stats.ps1`, `close-window.ps1`), 3 раунда, сценарии idle/tabs10, Electron 45.8.2 vs CEF-прототип vs Chrome 159. Ключевое: старый PELIX в простое жжёт ~37 % ядра; прототип на 10 вкладках тяжелее Chrome по памяти.
- [x] Проверочный прототип CEF 158 (C# WinForms + CefSharp 158.0.70 / CEF 158.0.7 + Chromium 158.0.8127.108): `prototype/Pelix.ChromiumProto/`, 45/45 автопроверок (`tests/prototype/proto-smoke.js`), README `prototype/README.md`. Это временный стенд, **не** конечная архитектура и не релиз (нет UI/функций PELIX, sandbox отключён).
- [x] Inno Setup 7.1.1 установлен per-user в `.tools/InnoSetup` (официальный `innosetup-7.1.1-x64.exe` с GitHub-релиза jrsoftware/issrc, подпись Pyrsys B.V. действительна, SHA-256 `8a5a6711c3766a6e5fb74f280ba0e3551e719ce94538d901fdbd1f8f9920b3f0`); старый `installer/pelix.iss`/`scripts/build-installer.ps1` не изменялись.
- [x] Установщик прототипа per-user: `prototype/installer/pelix-proto.iss`, `prototype/build-installer.ps1` → `prototype/dist/installer/PELIX-ChromiumPrototype-Setup-0.1.0.exe` (142,7 МБ, SHA-256 `4eefa830cdf04a02886b4e0fef433c3895f9df60e78d1e84c086b67936162fe7`; отдельный AppId, `%LOCALAPPDATA%\Programs\PELIX-ChromiumProto`, предупреждение «прототип», удаление только `%APPDATA%\PELIX-Chromium`). Smoke установщика `tests/prototype/installer-smoke.ps1`: **15/15 PASS** (тихая установка → запуск → окно 1280×800 → штатное закрытие → тихое удаление; `%APPDATA%\PELIX` не изменён).
- [ ] [BLOCKED] Сборка полного Chromium 159 из исходников и порт PELIX на него: на этой машине нет MSVC/Windows SDK, прав администратора, установленного VS; 4 ядра/32 ГБ; оценка 6–12+ ч сборки. Требуется отдельный хост; действия — `CHROMIUM_ARCHITECTURE_AUDIT.md` §5, `MIGRATION_PLAN.md` этапы 1–7.
- [x] Обновлён `docs/HANDOFF.md` (эта итерация), коммиты — см. `git log`.

## Оптимизация основного PELIX (Electron, итерация 2026-12-26)

Основной продукт остаётся на Electron 45.8.2 (Chromium 156); полная сборка Chromium 159 по-прежнему заблокирована (см. пункт `[BLOCKED]` выше). Выполнена оптимизация Electron-версии без смены движка и без потери функциональности.

- [x] Найдена и устранена причина простоя ~37 % ядра: бесконечные фоновые CSS-анимации chrome UI (`chPlayGlow` на всегда видимой `.mbtn.play`, `chSvcPulse`, `chOmniGlow`, `gamePulse`, свечение линии/бренда/активной вкладки). Убраны или заменены статическим свечением (`renderer/chrome/chrome.css`); спиннеры загрузки, eq при воспроизведении и тосты остались. По CDP GPU-процесс упал с ~43 % до ~1 %, UI-renderer — с ~20 % до ~0,1 %; idle CPU в бенчмарке **37,2 % → 0,2 %** (idle) и **36,0 % → 0,6 %** (tabs10).
- [x] Включён `process-per-site` (`main/main.js`): один renderer на сайт (scheme + host) внутри storage partition. 10 same-site вкладок теперь в 1 процессе; разные сайты/профили/приватные окна остаются раздельными. Процессов в tabs10: **18 → 6**, Σ WS **1469,1 → 484,9 МБ**.
- [x] Overlay WebUI перенесён на origin chrome (`pelix://chrome/overlay.html`, `pelix://chrome/ov/...`; `main/protocols.js`, `main/controller.js`, `renderer/overlay/index.html`): chrome + side + overlay делят один UI-renderer вместо постоянного отдельного процесса overlay.
- [x] Хелперы `Pelix.GameWatcher.exe` и `Pelix.SysHelper.exe` пересобраны как GUI-subsystem (`/target:winexe`; `scripts/build-helpers.ps1`, `helpers/*.cs`): больше не создаётся `conhost.exe` (~10,7 МБ WS / 6,3 МБ private на каждый), stdio-пайпы и UTF-8 сохранены.
- [x] Замеры после оптимизации (`tests/perf/bench.js --rounds=3 --apps=electron --scenarios=idle,tabs10`, 6 запусков, все `gracefulExit=true`, `test-results/perf/bench-2026-12-26T02-56-25-379Z.json`): idle — startup 226 мс, 6 процессов, Σ WS 442,2 МБ, private 346,1 МБ, CPU 0,2 %; tabs10 — 240 мс, 6 процессов, Σ WS 484,9 МБ, private 401,3 МБ, CPU 0,6 %. Для сравнения Chrome 159 (тот же стенд): idle 324 мс / 11 / 539,6 МБ / 347,2 МБ / 1,2 %; tabs10 333 мс / 11 / 560,6 МБ / 380,6 МБ / 1,8 %.
- [x] Тесты после изменений: `node --test tests\unit\` — **64/64 PASS**; `node tests\e2e.js` — **28/28 PASS** (лог `test-results/e2e-opt.log`).
- [x] Обновлены `PERFORMANCE_BASELINE.md` (§8), `PERFORMANCE_ROADMAP.md` (P0), `docs/ARCHITECTURE.md`, `docs/HANDOFF.md`.
- [!] Оговорка для мониторинга: Σ private `gpu-process` на этом стенде колеблется между запусками (~79–185 МБ); в официальном 3-раундовом прогоне private на уровне Chrome, но причина колебаний не локализована. `tabs10` проверяет 10 вкладок одного origin — для разных сайтов process-per-site создаёт отдельные renderer'ы, как и Chrome.

## Кастомизация в стиле Opera GX (итерация 2026-12-26)

Запрос пользователя: «делай всё на свой вкус, в стиле минимализм чтоб был похож на оперу джи икс». Сделаны пресет **GX Minimal**, компактная панель **«Быстрая настройка»** (Easy Setup) и полноценные библиотеки тем и курсоров.

- [x] `renderer/shared/gx-presets.js` (`window.PGPresets`): 7 пресетов оформления, акценты, встроенные и живые обои; новый пресет **GX Minimal** — красно-чёрная палитра, квадратные вкладки, компактная плотность, radius 2, свечение 0.7, blur off, обои `carbon-pulse`. Пресет применяется как полный патч оформления (палитра + форма вкладок + плотность + обои).
- [x] `renderer/overlay/overlay.js` + `overlay.css`: overlay kind `setup` — popover «Быстрая настройка» (392×720, справа под панелью, `persistent`, `focusReturn: 'chrome'`): пресеты, акценты, плотность, стиль вкладок, переключатели (закладки, музыка, боковая панель, вертикальные вкладки, свечение, размытие), 9 плиток обоев, «Сбросить», «Все настройки» → `pelix://settings/#appearance`. Открывается из меню (`activeTab` → `easySetup`) через `main/controller-ui.js openSetupPanel`; изменения применяются сразу: `setup:apply` → `applyAppearancePatch` (валидация `main/theme-codec.js`), `_sendState()` обновляет открытую панель.
- [x] `main/theme-codec.js` + `main/ipc-internal.js`: библиотека «Мои темы» — `theme.save/apply/remove/export/import`, хранение в `personalization.customThemes` (лимит 30, повторное имя перезаписывает запись), экспорт/импорт `.pelix-theme.json` с валидацией; UI в `renderer/internal/settings.js` (сохранить/применить/удалить/экспорт/импорт).
- [x] `renderer/shared/cursors.js` (`window.PGCursors`, `main/media.js` поддерживает `cursors`): «Системный», 4 встроенных SVG-курсора (`gx`, `blade`, `dot`, `cross`), импортированные `.cur/.ani/.png` из `media/cursors` через `pelix-media://`, удаление; выбор в `personalization.cursor`, применение к chrome/overlay/внутренним страницам через `--pelix-cursor` + `body.pelix-cur`. CSP внутренних страниц, chrome и overlay расширены `pelix-media:`; на всех страницах подключён `shared/cursors.js`.
- [x] `locales/ru.json` и `locales/en.json`: ключи `menu.easySetup`, `setup.*`, `settings.preset.gx`, `settings.themeLib.*`, `settings.cursor*`; структура и плейсхолдеры совпадают (`tests/unit/i18n.test.js`).
- [x] `tests/unit/themes.test.js`: валидаторы `theme-codec`, пресеты, курсоры, локали, статическая проводка; итого unit **79/79 PASS**.
- [x] `tests/e2e.js`: +6 проверок (итого **34/34 PASS**): рендер «Моих тем» и курсоров; save/apply/overwrite/delete темы; встроенный и кастомный (PNG) курсор + удаление; Easy Setup — открытие/рендер, живое применение пресета GX/акцента/плотности/формы/свечения/обоев/сброса, «Все настройки» → `pelix://settings/#appearance`. Скриншоты `test-results/easy-setup.png`, `settings-cursor.png`, `settings-themes.png`.
- [x] Обновлены `ROADMAP.md`, `CURRENT_FEATURES_INVENTORY.md` (§10), `docs/LIMITATIONS.md` (п.13), `docs/HANDOFF.md`, `README.md`.
- [!] Ручная проверка: реальные `.cur/.ani`-курсоры, нативные диалоги экспорта/импорта тем и импорта курсоров, внешний вид GX Minimal на реальном профиле.
- [ ] Пересборка `dist/` и установщика (`scripts/package.ps1` → `scripts/build-installer.ps1`) и E2E упакованной сборки — в этой итерации не выполнялись.

## Кнопки и всплывающие окна расширений на панели (итерация 2026-12-26)

Запрос пользователя: «тогда просто добавь расширения как и раньше хотел» — согласованный объём: кнопки действий расширений на панели и их popup. Встроенный VPN, прокси и VPN-функции не добавлялись и не менялись.

- [x] `main/extensions.js`: `extractActionMeta()` (`action` → `browser_action` → `page_action`, только строки/объект, пустые поля отбрасываются), `analyzeManifest()` больше не считает `action`/`browser_action`/`page_action` неподдерживаемыми (честные предупреждения для `page_action` — всегда видна, MV3 partial, `declarative_net_request`, `side_panel`, `native_messaging_hosts`, `proxy`); `pickIconPath()`/`resolveInsideRoot()`/`_readActionIcon()` — иконка из папки расширения (без выхода за корень, лимит 256 КБ, растр ужимается `nativeImage` до 32 px PNG, svg/gif/webp до 128 КБ inline); `actionFor(record, rt)` + кэш `_actionCache` (сбрасывается в `_save()`); `reload(id)` — перезагрузка включённого расширения из его папки (снимает старый runtime и перечитывает манифест). `list()` не изменён.
- [x] `preload/extension-popup-preload.js` (новый, sandbox+contextIsolation): синхронный запрос активной вкладки у main; мост `chrome.tabs.query` в main world (фильтрует `chrome-extension:` вкладки, подставляет активную вкладку PELIX/окно/индекс/pinned, умеет `tabs.get(-1)`), замер контента (Range + объединение видимых элементов, `position:fixed` пропускается, ResizeObserver/MutationObserver + опрос) → `pelix-ext-popup-size`; Escape → `pelix-ext-popup-command`.
- [x] `main/controller.js`: `_extPopup` (ленивый `WebContentsView` в сессии окна — обычной или приватной, preload popup, `contextIsolation/sandbox/nodeIntegration:false`, `devTools`, без `backgroundThrottling`, стек выше вкладок и ниже overlay), `_privateExtRuntime` (runtime приватного окна), `extensionActions()`, `_extensionActionInfo()`, `_syncExtensionPopup()` (закрытие при отключении/удалении/обновлении/смене popup), `toggleExtensionAction()`/`_openExtensionPopup()` (без popup — тост `extensions.noPopup`, без фейкового `chrome.action.onClicked`), `_showExtensionPopup()` (сразу при первом размере или через 450 мс), `onExtensionPopupSize()` (лимит 800×600), `_applyExtensionPopupBounds()` (у кнопки, выравнивание по правому краю, переворот вверх при нехватке места, отступы 6 px), `closeExtensionPopup()`, `_focusChrome()`, `_popupInfoFor(wc)`. Закрытие popup: `setOverlay`, `closeTransientOverlay`, `onTabFocus`, `tabsChanged`, `attachTabView`, `onWorkspaceChanged`, `runAction`, `win.on('blur')` (через `closeTransientOverlay`), `_onClosed`, `wc.on('destroyed')`. В `buildChromeState()` добавлены `extensionActions` и `extensionPopup`. Навигация popup: только `chrome-extension://<свой id>/`, http(s) — новая активная вкладка и закрытие popup; `window.open` запрещён, http(s) уходит в новую вкладку.
- [x] `main/controller-ui.js`: `openExtensionMenu()` (контекстное меню кнопки: «Настройки» при наличии `optionsPage`, «Перезагрузить», «Отключить/Включить», «Удалить», «Управление расширениями»), `_runExtensionCommand` case `reload`.
- [x] `main/ipc.js` + `main/window-manager.js`: `handleUi` case `extension.action` (якорь `rectToWindow`), `extension.popup` (close), `extension.menu`; IPC preload popup: `pelix-ext-popup-info` (sync), `pelix-ext-popup-size`, `pelix-ext-popup-command` — только для main frame `WebContentsView` из `findExtPopupByWebContents()`; popup намеренно отсутствует в `findUiByWebContents()`, поэтому `pelix:call` для него запрещён.
- [x] `renderer/chrome/chrome.js` + `chrome.css`: кнопки `ext-btn` (класс `tbtn ext-btn`, `data-act="ext-action"`, `data-id`, без `data-tb`) рендерятся перед кнопкой «Расширения» (или в конце, если она скрыта), иконка `<img class="ext-ic">` или puzzle-svg, `title`/`aria-label`, `open`/`aria-expanded` для открытого popup, `hide-l2` при компактной ширине; в режиме правки скрыты (`tb-editing .ext-btn`); клик → `extension.action` с rect, контекстное меню → `extension.menu`; mousedown в chrome вне кнопок действий при открытом popup → `extension.popup {cmd:'close'}`.
- [x] `locales/ru.json` + `en.json`: `extensions.menu.manage`, `extensions.menu.reload`, `extensions.noPopup`, `extensions.popupLoadFailed` (структурный паритет сохранён).
- [x] `tests/unit/extensions.test.js` (новый, 8 тестов): `extractActionMeta` (пустые/нестроковые, MV3/MV2/page_action, приоритет), `analyzeManifest` (action+popup в MV2 без предупреждений, MV3 partial с упоминанием action, `page_action` всегда видна, реальные ограничения MV3 остаются), `ExtensionManager.actionFor()` на временной папке (popup URL, имя runtime как fallback заголовка, inline data URL иконки, отказ при выходе пути за папку расширения и при чужом origin popup, `null` без действия/runtime). Итого unit **89/89 PASS**.
- [x] `tests/e2e.js`: изолированный профиль `E2E` с двумя фикстурами распакованных расширений в `test-results/e2e-ext-src` (`PELIX E2E Popup`: `browser_action.default_popup` + `icon.png` + `popup.js` с `chrome.tabs.query`; `PELIX E2E Plain`: `browser_action` без popup); +4 проверки: рендер кнопок/иконок/порядка/отсутствия `data-tb` и состояние; открытие popup по клику (DevTools-target `chrome-extension://…/popup.html`, активная вкладка в ответе `chrome.tabs.query`, размер вида 280×140, отсутствие `require`/`pelixChrome`, `open`/`aria-expanded`, `window.close()` и исчезновение target); закрытие по Escape, клику вне кнопки в панели, повторному клику и смене вкладки (с восстановлением исходной вкладки); тост для кнопки без popup и контекстное меню расширения (заголовок и 4 пункта в overlay). Итого E2E **38/38 PASS**.
- [x] Обновлены `docs/LIMITATIONS.md` (п. 1: кнопки и popup, ограничения badge/динамических API/`chrome.tabs.query`), `ROADMAP.md` (этап 4 и этап 14), `TASKS.md`, `docs/HANDOFF.md`.
- [!] Ручная проверка на реальных расширениях из Chrome Web Store (VPN/прокси-расширения, сложные popup, MV3 service worker) в этой итерации не выполнялась; автоматически проверены только фикстуры распакованных расширений.
- [ ] Пересборка `dist/` и установщика и E2E упакованной сборки — не выполнялись.

## Старый глаз, формы/размеры плиток и панели, удаление объектов (итерация 2026-12-26)

Запрос пользователя: «верни старый глаз и чтоб он мог интересно наблюдать за курсором, также сделай чтоб плитки можно было и менять и по одной и общим количеством, добавь чтоб можно было менять по разному, допустим вырезать и другими способами, также как и с плитками сделай и с панелью часов, также добавь функцию удаления».

- [x] **Старый глаз возвращён** (`renderer/internal/newtab.js`, `internal.css`): разметка `.nt-eye#ntEye` с гало, лучами, кольцами r1/r2, орбитами o1/o2, наклоном, веками (blink) и лицом `img.nt-banner-logo.nt-eye-face` (официальный `pelix://assets/brand/pelix-logo.png`), поверх — радужка `.nt-eye-iris`, зрачок `.nt-eye-pupil` и блик `.nt-eye-glint`; затмение `.nt-eclipse`/`.nt-ecl-disc` удалено.
- [x] **Наблюдение за курсором**: `bindEyeTracking()` + цикл `eyeStep()` на `requestAnimationFrame`; две скорости — радужка/блик (`--ix/--iy`, lerp 0.30/0.28) обгоняют медленный наклон/кольца/лучи/орбиты (`--ex/--ey`, lerp 0.14/0.15); `--look` (0–1) расширяет зрачок и радужку; после 1.6 с покоя глаз «бродит» сам (~22 fps, синусоида), при движении/наведении/нажатии/скролле снова смотрит на курсор, при уходе курсора/потере фокуса возвращается в центр; уважает «Анимации: выкл» (`motionAllowed()`/`body.no-anim`).
- [x] **Модель оформления** (`renderer/shared/newtab-model.js` + `main/newtab-layout.js`, IPC `newtab.appearance`): формы `cut|round|square|pill` (`.nt-cut.shape-*`, у капсулы `border-radius:999px` и без clip-path), масштаб плиток 70–140 % (`--ts`), панели часов 80–140 % (`--panel-scale` — внутренние размеры, не zoom), размеры плиток `s|m|l` (l занимает 2 колонки), переключатели блоков `showAddTile/showBanner/showSearch/showMusic/showTop`; `sanitizeAppearance`, `DEFAULT_APPEARANCE`, `nextShape`, `nextTileSize`, `clampTileScale`, `clampPanelScale`; дефолты в `main/constants.js` (`startPage`).
- [x] **Редактор новой вкладки**: в верхней панели — глобальные кнопки формы и размера плиток, формы и размера панели часов, 9 переключателей блоков, «Сбросить», «Готово»; у каждой плитки 4 кнопки (изменить, размер m→l→s, форма по кругу, удалить с подтверждением); в плавающей панели свободного редактора — `−`/`+`/сброс объекта и для плиток `Размер`/`Форма`, для всех объектов `Удалить` (плитка — с подтверждением, «Добавить сайт»/музыка/поиск/верхняя панель/глаз/надпись — скрытие блока, панель часов — скрытие часов, даты и погоды); общий сброс возвращает оформление и раскладку, но не удалённые плитки.
- [x] **Настройки → Блоки стартовой страницы** (`renderer/internal/settings.js`): добавлены переключатели погоды, глаза/надписи, поиска, музыки, верхней панели, кнопки «Добавить сайт»; селекты форм и ползунки размеров плиток/панели; кнопка «Сбросить оформление»; `svAppearance()` обновляет `PG.state`.
- [x] **Локали** `locales/ru.json` + `en.json`: 43 ключа на язык (подписи форм/размеров, подсказки, блоки, удаление объекта, настройки оформления) — паритет сохранён.
- [x] **Тесты**: unit **91/91 PASS** (+2 в `tests/unit/newtab.test.js`: санитайзер/циклы форм и размеров, персистентность/сброс `saveAppearance`, маркеры глаза/форм/CSS, локали); E2E **41/41 PASS** (+3 проверки: старый глаз с официальным лицом, геометрия и части; следование за курсором/расширение зрачка/блуждание/no-anim; формы и размеры плиток и панели, индивидуальные и общие, переключатели, удаление плитки и объектов из HUD, сохранение после перезагрузки, карточка настроек и сброс оформления). В E2E добавлен перехват доверенных (физических) событий мыши/указателя, чтобы движение реальной мыши не сбивало синтетические проверки перетаскивания и слежения за курсором.
- [x] Обновлены `ROADMAP.md` (этап 15), `docs/LIMITATIONS.md` (п. 24), `docs/HANDOFF.md`.
- [!] Ручная проверка на реальном профиле (живой курсор, переключение форм/размеров, удаление и возврат блоков) в этой итерации не выполнялась.
- [ ] Пересборка `dist/` и установщика и E2E упакованной сборки — не выполнялись.
