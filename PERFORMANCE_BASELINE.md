# Базовая производительность PELIX (замеры 2026-12-26)

Документ фиксирует **фактические** замеры на текущей машине: старый PELIX 1.0.0 (Electron 45.8.2) против проверочного прототипа (CEF 158, C# WinForms) против установленного Google Chrome 159. Полный Chromium из исходников на этой машине не собран (см. `CHROMIUM_ARCHITECTURE_AUDIT.md` §5), поэтому его собственных чисел здесь нет — цели и прогноз вынесены в `PERFORMANCE_ROADMAP.md`.

## 1. Стенд и методика

| Параметр | Значение |
|---|---|
| Машина | DESKTOP-LK6CHMB |
| CPU | Intel Core i5-7400 @ 3.00 GHz (4 ядра / 4 потока) |
| RAM | 31,9 ГБ |
| GPU | NVIDIA GeForce GTX 950, драйвер 32.0.15.8278 (2 ГБ) |
| ОС | Windows 10 Pro, 10.0.19045 |
| Chrome | 159.0.8154.113 (`C:\Program Files\Google\Chrome\Application\chrome.exe`) |
| Electron | 45.8.2 (`node_modules\electron\dist\electron.exe`) |
| Прототип | `prototype\Pelix.ChromiumProto\bin\Release\net462\win-x64\Pelix.ChromiumProto.exe`, CEF 158.0.7 (Chromium 158.0.8127.108) |
| Инструмент | `tests/perf/bench.js` + `tests/perf/proc-stats.ps1` + `tests/perf/close-window.ps1` |
| Сырые результаты | `test-results/perf/bench-2026-12-26T02-11-32-340Z.json` (не коммитится, `test-results/` в `.gitignore`), лог `test-results/perf/bench-run.log` |

### Сценарии (одинаковые для всех трёх приложений)

- Локальный HTTP-сервер на 127.0.0.1 раздаёт страницы `/p/0 … /p/10`: тёмная страница с шапкой, заголовком и 40 абзацами текста (двухколоночная вёрстка), `Cache-Control: no-store`.
- **`idle`** — одно окно, одна страница `/p/0`.
- **`tabs10`** — то же окно, затем из самой страницы 9 раз вызывается `window.open('/p/N','_blank')` с `userGesture: true` (в PELIX и прототипе это открывает новые вкладки, в Chrome — новые вкладки того же окна); ожидается 10 готовых (`document.readyState === 'complete'`) страниц `/p/*`.

### Как запускались

| Приложение | Команда |
|---|---|
| PELIX Electron | `electron.exe . --pelix-userdata=<temp> --e2e --url=http://127.0.0.1:<port>/p/0 --remote-debugging-port=<port>` |
| Прототип CEF | `Pelix.ChromiumProto.exe --userdata=<temp> --no-restore --url=http://127.0.0.1:<port>/p/0 --remote-debugging-port=<port>` |
| Chrome | `chrome.exe --user-data-dir=<temp> --no-first-run --no-default-browser-check --disable-default-apps --window-size=1280,800 --remote-debugging-port=<port> http://127.0.0.1:<port>/p/0` |

У каждого запуска — свой временный каталог данных (реальный `%APPDATA%\PELIX` не затрагивался), 3 раунда, порядок приложений чередовался (в нечётных раундах прямой, в чётных обратный).

### Что именно измерялось

- **startup, мс** — от `spawn` процесса до появления первого page-target в CDP `http://127.0.0.1:<port>/json/list`. Это время до готовности DevTools-цели, а **не** до полной отрисовки окна: у Electron первые page-target — внутренние UI-страницы (chrome/overlay/side), у прототипа и Chrome — сама страница `/p/0`. Числа между приложениями сравнимы лишь грубо.
- **pages** — `benchPages / pageTargets`: число страниц `/p/*` / всех page-target в окне (у Electron всегда +3 внутренних UI-target: chrome, side, overlay).
- **procs** — число процессов в дереве корневого PID (`Win32_Process.ParentProcessId`, рекурсивно).
- **WS, МБ** — сумма `WorkingSet64` процессов дерева. Важно: рабочие наборы считают разделяемые страницы в каждом процессе, поэтому сумма по многим процессам завышена.
- **private, МБ** — сумма `PrivateMemorySize64` (приватные байты, не разделяемые между процессами) — более честная оценка «уникальной» памяти.
- **idle CPU, %** — `(CPU2 − CPU1) / 5 с × 100` по сумме `Process.CPU` дерева, т.е. **доля одного ядра** (100 % = одно полностью занятое ядро из 4). Замер после загрузки страниц и паузы ~1,5 с; окно в этот момент было на переднем плане.
- **gracefulExit** — закрытие штатным способом (WM_CLOSE окна для Electron/прототипа, CDP `Browser.close` для Chrome) и фактическое завершение корневого процесса. Во всех 18 запусках — `true`.

## 2. Результаты по раундам

```
r1 idle   electron startup=247ms pages=1/4   procs=9  ws=605.0MB  priv=349.4MB  idleCPU=37.2%
r1 idle   proto    startup=531ms pages=1/1   procs=7  ws=425.2MB  priv=324.3MB  idleCPU=2.8%
r1 idle   chrome   startup=327ms pages=1/1   procs=11 ws=517.4MB  priv=323.4MB  idleCPU=0.6%
r1 tabs10 electron startup=243ms pages=10/13 procs=18 ws=1470.1MB priv=671.8MB  idleCPU=37.4%
r1 tabs10 proto    startup=527ms pages=10/10 procs=16 ws=1040.8MB priv=711.9MB  idleCPU=5.2%
r1 tabs10 chrome   startup=327ms pages=10/10 procs=11 ws=571.6MB  priv=380.6MB  idleCPU=1.8%
r2 idle   chrome   startup=303ms pages=1/1   procs=11 ws=539.6MB  priv=347.2MB  idleCPU=1.2%
r2 idle   proto    startup=452ms pages=1/1   procs=7  ws=419.7MB  priv=315.8MB  idleCPU=0.4%
r2 idle   electron startup=262ms pages=1/4   procs=9  ws=598.8MB  priv=343.7MB  idleCPU=37.8%
r2 tabs10 chrome   startup=387ms pages=10/10 procs=11 ws=560.6MB  priv=386.1MB  idleCPU=2.2%
r2 tabs10 proto    startup=563ms pages=10/10 procs=16 ws=1040.0MB priv=716.2MB  idleCPU=4.4%
r2 tabs10 electron startup=223ms pages=10/13 procs=18 ws=1466.9MB priv=611.9MB  idleCPU=35.6%
r3 idle   electron startup=236ms pages=1/4   procs=9  ws=608.2MB  priv=351.4MB  idleCPU=37.2%
r3 idle   proto    startup=493ms pages=1/1   procs=7  ws=422.2MB  priv=321.2MB  idleCPU=2.2%
r3 idle   chrome   startup=324ms pages=1/1   procs=11 ws=541.2MB  priv=349.7MB  idleCPU=1.6%
r3 tabs10 electron startup=234ms pages=10/13 procs=18 ws=1469.1MB priv=605.4MB  idleCPU=36.0%
r3 tabs10 proto    startup=450ms pages=10/10 procs=16 ws=1042.5MB priv=722.3MB  idleCPU=1.2%
r3 tabs10 chrome   startup=333ms pages=10/10 procs=11 ws=553.4MB  priv=347.8MB  idleCPU=0.2%
```

## 3. Медианы (3 раунда)

### idle — 1 окно, 1 страница

| Приложение | startup | процессов | Σ WS | Σ private | idle CPU (доля ядра) |
|---|---:|---:|---:|---:|---:|
| **PELIX 1.0.0 (Electron 45.8.2)** | 247 мс | 9 | 605,0 МБ | 349,4 МБ | **37,2 %** |
| **PELIX Chromium-прототип (CEF 158)** | 493 мс | 7 | 422,2 МБ | 321,2 МБ | 2,2 % |
| **Google Chrome 159 (stable)** | 324 мс | 11 | 539,6 МБ | 347,2 МБ | 1,2 % |

### tabs10 — 1 окно, 10 страниц

| Приложение | startup | процессов | Σ WS | Σ private | idle CPU (доля ядра) |
|---|---:|---:|---:|---:|---:|
| **PELIX 1.0.0 (Electron 45.8.2)** | 234 мс | 18 | 1469,1 МБ | 611,9 МБ | **36,0 %** |
| **PELIX Chromium-прототип (CEF 158)** | 527 мс | 16 | 1040,8 МБ | 716,2 МБ | 4,4 % |
| **Google Chrome 159 (stable)** | 333 мс | 11 | 560,6 МБ | 380,6 МБ | 1,8 % |

### Состав дерева процессов (раунд 2)

| Сценарий | Electron | Прототип CEF | Chrome |
|---|---|---|---|
| idle | `electron` ×7 + `Pelix.GameWatcher` ×1 + `conhost` ×1 = 9 | `Pelix.ChromiumProto` ×1 + `CefSharp.BrowserSubprocess` ×6 = 7 | `chrome` ×11 |
| tabs10 | `electron` ×16 + `Pelix.GameWatcher` ×1 + `conhost` ×1 = 18 | `Pelix.ChromiumProto` ×1 + `CefSharp.BrowserSubprocess` ×15 = 16 | `chrome` ×11 (все 10 вкладок одного сайта в одном renderer-процессе) |

## 4. Дисковый след (фактически на диске)

| Компонент | Размер | Файлов |
|---|---:|---:|
| `node_modules\electron\dist` (дистрибутив Electron 45.8.2) | 357,7 МБ | 73 |
| Упакованная сборка PELIX `dist\PELIX-win32-x64` (по `docs/HANDOFF.md`) | 362,4 МБ | — |
| Прототип `bin\Release\net462\win-x64` (CefSharp + CEF 158 runtime) | 454,9 МБ | 251 |
| Установщик прототипа `prototype\dist\installer\PELIX-ChromiumPrototype-Setup-0.1.0.exe` (сжатый) | 142,7 МБ | 1 |
| Установленный прототип (`%LOCALAPPDATA%\Programs\PELIX-ChromiumProto`) | 459,3 МБ | 253 |
| `C:\Program Files\Google\Chrome\Application` (установленный Chrome, включая служебные файлы) | 531,8 МБ | 275 |

## 5. GPU

- Прототип: CDP `SystemInfo.getInfo` возвращает `devices: ["4318 NVIDIA GeForce GTX 950", "5140 Microsoft Basic Render Driver"]` и доступный `featureStatus` для композитинга/растеризации — аппаратный GPU используется (проверено в `tests/prototype/proto-smoke.js`).
- Старый PELIX: работает с аппаратным ускорением (настройка «Аппаратное ускорение» в профиле; отдельного замера GPU-загрузки/FPS в этом прогоне не делалось).
- Chrome: GPU-загрузка/FPS в этом прогоне не измерялись.
- **Не измерялось**: загрузка GPU (%), FPS анимаций, энергопотребление, время до первой отрисовки (First Meaningful Paint), скорость блокировки рекламы.

## 6. Выводы (честно)

1. **Старый PELIX на Electron — самый тяжёлый из трёх по памяти и простою CPU.** 605 МБ Σ WS / 349 МБ private в простое и 1469 МБ Σ WS / 612 МБ private на 10 вкладках; при этом он постоянно потребляет **~0,36–0,37 ядра** (37 % одного ядра) в простое. Причина в этом прогоне не профилировалась; наиболее вероятны постоянные таймеры/анимации chrome-слоя или фоновые процессы рендереров (в дереве также виден `Pelix.GameWatcher.exe` — штатный хелпер старого PELIX). Это главный кандидат на оптимизацию ещё до миграции.
2. **Прототип на CEF 158 в простое легче Electron** по Σ WS (422 против 605 МБ) и private (321 против 349 МБ) и почти не жжёт CPU (2,2 % ядра против 37 %). Но на 10 вкладках он **проигрывает Chrome 159** по памяти (Σ WS 1041 против 561 МБ, private 716 против 381 МБ): 15 субпроцессов, нет общих renderer-процессов для одного сайта, больше накладных расходов на процесс, плюс кэш/служебные процессы CEF. Это ожидаемо для прототипа без оптимизации процесса и с C#-обвязкой.
3. **Chrome 159 — эталон процесса:** 11 процессов в обоих сценариях (все 10 вкладок одного сайта делят один renderer), 540 → 561 МБ Σ WS, 347 → 381 МБ private, простой CPU 1,2–1,8 % ядра. Полноценный Chromium-браузер при правильной настройке process model должен быть в этом же классе; дополнительный вес даст только собственный WebUI chrome-слой (по опыту — ещё один renderer ~50–150 МБ).
4. **Startup** по используемой метрике (время до первого CDP page-target) у Electron наименьший (234–247 мс), у Chrome 324–333 мс, у прототипа 493–527 мс. Метрика не равна времени до интерактивного окна: у Electron target’ы появляются раньше готовности UI, у CEF-прототипа заметную долю занимает инициализация CEF/CefSharp. Для честного сравнения в следующих прогонах нужно мерить время до события «первая отрисовка контента» (CDP `Page.lifecycleEvent`/`firstMeaningfulPaint` + кадр окна).
5. **Все 18 запусков завершились штатно** (`gracefulExit=true`), без оставшихся процессов; это подтверждает корректность завершения старого PELIX, прототипа и Chrome.
6. **Ограничения замеров**: 3 раунда, один локальный статичный сайт, холодный/тёплый кэш не контролировался, CPU-фон машины (IDE/агент) не выключался, Σ WS завышает память при общих страницах, startup измерен по CDP. Числа пригодны для базового сравнения «до/после», а не как абсолютный бенчмарк.

## 7. Как воспроизвести

```powershell
cd C:\Users\User01\PELIX
& '.tools\node\node-v26.15.1-win-x64\node.exe' tests\perf\bench.js --rounds=3
# быстрый прогон только нужного:
& '.tools\node\node-v26.15.1-win-x64\node.exe' tests\perf\bench.js --rounds=1 --apps=proto,chrome --scenarios=idle,tabs10
```

Перед запуском убедиться, что не работают другие экземпляры PELIX/прототипа/Chrome (`tests\prototype\kill-proto.ps1`), и не запускать на машине тяжёлых задач — замеры чувствительны к фону.

## 8. После оптимизации Electron-версии (2026-12-26)

Оптимизирован основной PELIX (Electron 45.8.2) без перехода на другой движок; функциональность, sandbox и UI сохранены. Что изменено:

- **`process-per-site`** (`main/main.js`, `app.commandLine.appendSwitch('process-per-site')`): один renderer на сайт (scheme + host) внутри storage partition, как в процессной модели Chromium. Вкладки одного сайта делят процесс; сайты других хостов, другие профили и приватные окна остаются в отдельных процессах (разные storage partition).
- **overlay WebUI перенесён на origin chrome**: `pelix://chrome/overlay.html`, ресурсы `pelix://chrome/ov/…` (`main/protocols.js`, `main/controller.js`, `renderer/overlay/index.html`). Теперь chrome-панель, side-панель и overlay — один site `pelix://chrome` и один renderer-процесс вместо отдельного всегда запущенного процесса под overlay.
- **Убраны бесконечные фоновые CSS-анимации chrome UI** (`renderer/chrome/chrome.css`): свечение линии/бренда, пульсация play-кнопки (`chPlayGlow`, `box-shadow` на всегда присутствующей `.mbtn.play`), `chSvcPulse`, `chOmniGlow`, `gamePulse`, `chTabLine`. Статическое неоновое свечение, hover-transition, спиннеры загрузки и тосты сохранены; `eq`-анимация остаётся только на время воспроизведения музыки.
- **Хелперы собраны как GUI-subsystem (`/target:winexe`)**: `helpers/GameWatcher.cs`, `helpers/SysHelper.cs`, `scripts/build-helpers.ps1`, пересобраны `helpers/bin/*.exe`. Windows больше не создаёт рядом с ними `conhost.exe` (~10,7 МБ WS / 6,3 МБ private на каждый); обмен по stdin/stdout-пайпам и UTF-8 сохранён (`Console.SetOut` через `StreamWriter(UTF8)`).

Методика та же (`tests/perf/bench.js`), 3 раунда, только Electron (`--rounds=3 --apps=electron --scenarios=idle,tabs10`); Chrome и CEF-прототип не перезапускались — их числа из §3 (тот же стенд и день). Сырой JSON: `test-results/perf/bench-2026-12-26T02-56-25-379Z.json`, лог: `test-results/perf/bench-opt-electron.log`. Все 6 запусков — `gracefulExit=true`.

```
r1 idle   electron startup=257ms pages=1/4   procs=6 ws=443.8MB priv=351.4MB idleCPU=0.2%
r2 idle   electron startup=226ms pages=1/4   procs=6 ws=435.5MB priv=343.7MB idleCPU=0.2%
r3 idle   electron startup=225ms pages=1/4   procs=6 ws=442.2MB priv=346.1MB idleCPU=0.2%
r1 tabs10 electron startup=239ms pages=10/13 procs=6 ws=481.1MB priv=394.6MB idleCPU=1.0%
r2 tabs10 electron startup=240ms pages=10/13 procs=6 ws=486.7MB priv=401.3MB idleCPU=0.0%
r3 tabs10 electron startup=273ms pages=10/13 procs=6 ws=484.9MB priv=403.3MB idleCPU=0.6%
```

### idle — 1 окно, 1 страница (медианы)

| Версия | startup | процессов | Σ WS | Σ private | idle CPU (доля ядра) |
|---|---:|---:|---:|---:|---:|
| PELIX Electron **до** | 247 мс | 9 | 605,0 МБ | 349,4 МБ | 37,2 % |
| **PELIX Electron после** | **226 мс** | **6** | **442,2 МБ** | **346,1 МБ** | **0,2 %** |
| Google Chrome 159 (для сравнения) | 324 мс | 11 | 539,6 МБ | 347,2 МБ | 1,2 % |

### tabs10 — 1 окно, 10 страниц (медианы)

| Версия | startup | процессов | Σ WS | Σ private | idle CPU (доля ядра) |
|---|---:|---:|---:|---:|---:|
| PELIX Electron **до** | 234 мс | 18 | 1469,1 МБ | 611,9 МБ | 36,0 % |
| **PELIX Electron после** | **240 мс** | **6** | **484,9 МБ** | **401,3 МБ** | **0,6 %** |
| Google Chrome 159 (для сравнения) | 333 мс | 11 | 560,6 МБ | 380,6 МБ | 1,8 % |

Итог относительно Chrome 159 (медианы, тот же стенд): Σ WS ниже на 18 % (idle) и на 13,5 % (tabs10); Σ private — на уровне Chrome в idle (−0,3 %) и +5,4 % в tabs10; процессов 6 против 11; idle CPU 0,2–0,6 % против 1,2–1,8 %. Относительно исходного Electron: Σ WS −27 % / −67 %, Σ private −1 % / −34 %, idle CPU −99 %, процессов 9→6 / 18→6.

Состав дерева после оптимизации (оба сценария): `electron` ×5 — browser, gpu-process, NetworkService, UI renderer (chrome + side + overlay в одном процессе) и content renderer — плюс `Pelix.GameWatcher` ×1 = 6 процессов. В `tabs10` все 10 same-site вкладок живут в одном content renderer; UI-target’ы по-прежнему 3 (chrome, side, overlay), page-target’ов 13.

Оговорки (честно):

- Сценарий `tabs10` — 10 вкладок **одного origin**. На разных сайтах PELIX, как и Chrome, создаёт отдельный renderer на сайт; экономия достигается за счёт устранения дублирования renderer’ов для same-site вкладок и постоянного процесса overlay. Обратная сторона `process-per-site` — вкладки одного сайта делят main thread/event loop (разные сайты изолированы, как раньше).
- Σ private `gpu-process` на этом стенде заметно колеблется между запусками (наблюдалось от ~79 до ~176 МБ; в одном одиночном прогоне после объединения UI idle private был 245 МБ, в официальном 3-раундовом — 346 МБ). В таблице — официальный 3-раундовый прогон; вывод «на уровне Chrome» опирается и на Σ WS, и на private.
- Startup по-прежнему измеряется до первого CDP page-target (не до интерактивного окна). Хелперы (GameWatcher) входят в сумму процессов и памяти, как и в базовом замере.
- После изменений: `node --test tests\unit\` — **64/64 PASS**, `node tests\e2e.js` — **28/28 PASS** (лог `test-results/e2e-opt.log`).
