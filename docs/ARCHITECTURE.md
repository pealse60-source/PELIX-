# Архитектура PELIX

## Обзор
```
main/main.js
 ├─ AppPaths / Store (атомарный JSON)
 ├─ ProfileManager (profiles.json) → ProfileContext (активный профиль)
 │   ├─ SettingsStore          настройки, темы, раскладка, модули, hotkeys
 │   ├─ Session (persist:profile-<id>)  ← network.js (adblock, cookies, URLhaus, permissions)
 │   ├─ TabSessionStore        сессия окон/вкладок, backup
 │   ├─ HistoryStore / BookmarksStore
 │   ├─ DownloadManager        очередь, прогресс, Defender
 │   ├─ ExtensionManager       CRX/ZIP, loadExtension, private-раздел
 │   ├─ PasswordVault          scrypt + AES-256-GCM
 │   ├─ MusicService, NotificationService, Translator, ScreenshotService
 │   └─ Workspaces (хранятся в settings)
 ├─ WindowManager
 │   └─ BrowserWindowController (BaseWindow)
 │       ├─ chromeView   (pelix://chrome/, renderer/chrome, sandbox, preload chrome-preload)
 │       ├─ sideView    (pelix://chrome/side.html: вертикальные вкладки/сайдбар, тот же renderer)
 │       ├─ tab views   (WebContentsView на вкладку, page-preload, sandbox)
 │       ├─ overlayView (pelix://chrome/overlay.html, renderer/overlay, прозрачный, popover/menu/modal; тот же renderer, что chrome/side)
 │       └─ Split View: 2 панели, перетаскиваемая граница через overlay
 ├─ PerformanceEngine (профили, сон вкладок, memory guard)
 ├─ GameModeService + GameWatcher.exe (Win32, полный экран)
 ├─ SystemMonitor + SysHelper.exe (CPU/RAM/network/nvidia-smi)
 ├─ HotkeyManager (before-input-event на всех WebContents)
 ├─ Updater (HTTPS-манифест, SHA-256)
 └─ InternalProtocol (pelix://, pelix-media://)
```

## Окно и слои
`BaseWindow` (frameless, тёмный фон, `backgroundMaterial` при поддержке ОС) содержит:
- `chromeView` — верхняя панель (табы, тулбар, закладки, сайдбар, музыкальная полоса). Высота вычисляется рендерером chrome и сообщается main (`ui:setChromeHeight`).
- Контентные `WebContentsView` — позиционируются в области ниже chrome и правее сайдбара. Скрытые вкладки имеют bounds 0×0 и `setVisible(false)`.
- `overlayView` — прозрачный слой над всей областью окна, но с bounds только текущего поповера (подсказки адресной строки, меню, панель расширений, запросы разрешений, парольные модалки). Закрывается по Escape/blur/клику вне.

Popover получает данные через IPC и возвращает выбранное действие; никакой HTML сайтов не попадает в chrome-контекст.

Процессная модель: в `main/main.js` включён `--process-per-site` — Chromium держит один renderer на сайт (scheme + host) в пределах storage partition. Благодаря этому chrome, side и overlay (`pelix://chrome/…`) живут в одном UI-renderer-процессе, а вкладки одного сайта — в одном content-renderer (разные сайты, профили и приватные окна — отдельные процессы). Overlay-файлы раздаются протоколом по `pelix://chrome/overlay.html` и `pelix://chrome/ov/…` (`main/protocols.js`). Хелперы `Pelix.GameWatcher.exe` и `Pelix.SysHelper.exe` собираются как GUI-subsystem (`/target:winexe`) и работают через stdio-пайпы, поэтому не порождают `conhost.exe`.

## Вкладки
`Tab` — модель: id, url, title, favicon, pinned, muted, asleep, groupId, workspaceId, loading, canGoBack/Forward, error, zoom, splitRole. `WebContentsView` создаётся лениво; при засыпании уничтожается, метаданные сохраняются, при активации пересоздаётся и загружает URL. Аудио-вкладки и закреплённые (по умолчанию) не засыпают.

Рабочие пространства хранят набор вкладок; переключение пространства сохраняет текущее и поднимает целевое. Группы — пользовательские (имя, цвет) + авто-группы по домену (опция). Split View — две панели (primary/secondary) с пропорцией 30–70%, перетаскивание границы.

## Preload-границы
- `chrome-preload.js` / `internal-preload.js`: `contextBridge` с белым списком IPC-каналов. Main проверяет `event.senderFrame.url` (должен быть `file://.../renderer/chrome|overlay` или `pelix://`).
- `page-preload.js`: только необходимое для веб-страниц (Media Session → main, формы → запрос сохранения/автозаполнения, обёртка Notification, приём переводов). Работает в изолированном мире; мост в main world — через `window.postMessage` с случайным токеном сессии.

## Потоки данных и хранение
`%APPDATA%\PELIX\`
- `profiles.json` — реестр профилей и активный профиль.
- `profiles\<id>\profile.json` — метаданные.
- `profiles\<id>\settings.json` — все настройки.
- `profiles\<id>\bookmarks.json`, `history.json`, `downloads.json`, `passwords.json`, `session.json`, `stats.json`, `media\`, `backups\`, `filters\`, `extensions\`.
- `Partitions\profile-<id>\` — Chromium-хранилище профиля; `Partitions\profile-<id>-ws-<wsId>\` — отдельное хранилище пространства (свои куки, входы, кеш); `Partitions\private-<uuid>\` — временное для приватных окон с расширениями (удаляется).
- Пространство = отдельная сессия Chromium. Вкладка получает сессию своего пространства (`ctx.sessionForWorkspace`), поэтому вход на сайте в одном пространстве не виден в другом. Пространство `default` («Основное») остаётся в старой сессии профиля, чтобы прежние входы не потерялись. При удалении пространства его сессия и папка `Partitions\profile-<id>-ws-<wsId>\` очищаются.
- `logs\main.log` — локальный ротируемый лог (2×2 МБ).

Все JSON пишутся атомарно (`*.tmp` + rename). Сессия сохраняется с дебаунсом и периодически; бэкапы — каждые N минут (по умолчанию 5), ротация 12 копий; ручной бэкап и восстановление.

## Сетевой слой
Один `session.webRequest` listener на сессию:
1. `onBeforeRequest`: блок-лист URLhaus → блокировка; фильтр-движок (если включён и сайт не в белом списке) → блокировка/исключение; cookies-политика (удаление Cookie для block-all/third-party).
2. `onBeforeSendHeaders`: вырезание `Cookie` по политике.
3. `onHeadersReceived`: вырезание `Set-Cookie` по политике.
4. `onCompleted`/`onErrorOccurred`: освобождение временных записей.
Косметические фильтры применяются через `webContents.insertCSS` на `did-finish-load`/`dom-ready` (доменные + ограниченный набор общих селекторов).

## Адаптивный движок
Профили: `max` (сон 0 мин, throttling выкл.), `balanced` (сон 30 мин, порог памяти 75% системы), `normal` (сон 60 мин), `custom`. Тик каждые 15 с: сон вкладок по времени, memory guard по системной памяти (SysHelper) или размеру приложения, применение к новым вкладкам. Game Mode переключает профиль и возвращает предыдущий.

## Game Mode
`Pelix.GameWatcher.exe --stdin --watchlist ...` опрашивает foreground-окно (Win32, без инъекций). Game Mode всегда включён и не отключается; пользовательского UI (тумблера, HUD, горячей клавиши) нет. Событие «игра» → применить профиль из привязки или профиль по умолчанию, усыпить фоновые вкладки, приостановить уведомления и поставить живые обои на паузу. Выход — обратные действия (профиль, уведомления, обои); окна браузера при входе и выходе не сворачиваются, не разворачиваются и не открываются.

## Безопасность
- `sandbox: true` для chrome/overlay/внутренних страниц; `contextIsolation: true`, `nodeIntegration: false` везде.
- Навигация контентных view ограничена http/https (+ pelix:// для внутренних вкладок); `will-navigate`/`setWindowOpenHandler` перенаправляют новые окна во вкладки/приватные окна; file:// и нестандартные схемы блокируются.
- Разрешения сайтов — только через явный запрос пользователю; решения хранятся по origin.
- Пароли: AES-256-GCM, ключ через scrypt (N=32768, r=8, p=1) от мастер-пароля; в памяти ключ/записи только после разблокировки; авто-блокировка по таймауту.
