'use strict';
// PELIX Chromium prototype — automated smoke test.
// Drives the real WinForms + CEF app through Windows keyboard input (Ctrl+L/T/W/Tab, typed URLs),
// inspects pages over CDP, checks session persistence, profile isolation, cookies, GPU and clean shutdown.
//
// Usage: node tests/prototype/proto-smoke.js [path\to\Pelix.ChromiumProto.exe]
const { spawn, execFileSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const EXE = process.argv[2] || path.resolve(__dirname, '..', '..', 'prototype', 'Pelix.ChromiumProto', 'bin', 'Release', 'net462', 'win-x64', 'Pelix.ChromiumProto.exe');
const SEND_KEYS = path.join(__dirname, 'send-keys.ps1');
const PROC_NAME = 'Pelix.ChromiumProto';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { passed++; console.log('PASS  ' + name); }
  else { failed++; failures.push(name + (detail ? ': ' + detail : '')); console.log('FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

// ── Local test site ────────────────────────────────────────────────────────────
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      if (u.pathname === '/setcookie') {
        res.end('<!doctype html><title>Set Cookie Page</title><h1 id="h">cookie set</h1><script>document.cookie="protoA=1; max-age=86400; path=/"; localStorage.setItem("pelixKey","stored-42"); document.title="Set Cookie Page";</script>');
      } else if (u.pathname === '/getcookie') {
        res.end('<!doctype html><title>Get Cookie Page</title><h1 id="h">read</h1>');
      } else if (u.pathname === '/popup') {
        res.end('<!doctype html><title>Popup Opener</title><button id="b" onclick="window.open(\'/opened\', \'_blank\')">open</button>');
      } else if (u.pathname === '/opened') {
        res.end('<!doctype html><title>Popup Target</title><h1>opened</h1>');
      } else if (u.pathname === '/video') {
        res.end('<!doctype html><title>Media Page</title><h1>media</h1>');
      } else {
        const n = u.pathname.replace(/^\//, '') || 'index';
        res.end(`<!doctype html><title>Page ${n}</title><h1 id="h">PELIX local ${n}</h1><p>local page ${n}</p>`);
      }
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

// ── CDP helpers ───────────────────────────────────────────────────────────────
async function targets(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/list`);
    return await r.json();
  } catch (_) { return []; }
}
function pageTargets(list) { return (list || []).filter((t) => t.type === 'page'); }

async function waitFor(fn, timeoutMs = 20000, interval = 150) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (_) { /* retry */ }
    await sleep(interval);
  }
  return null;
}

function cdpCall(wsUrl, method, params = {}) {
  return new Promise((resolve, reject) => {
    let ws;
    const timer = setTimeout(() => { try { ws && ws.close(); } catch (_) {} reject(new Error('CDP timeout ' + method)); }, 8000);
    try { ws = new WebSocket(wsUrl); } catch (e) { clearTimeout(timer); reject(e); return; }
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg.id !== 1) return;
      clearTimeout(timer); try { ws.close(); } catch (_) {}
      if (msg.error) reject(new Error(method + ': ' + msg.error.message)); else resolve(msg.result);
    };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('CDP websocket error')); };
  });
}

async function evalInPage(port, urlPart, expression, userGesture = false) {
  const t = (await pageTargets(await targets(port))).find((x) => x.url.includes(urlPart));
  if (!t) throw new Error('no page target matching ' + urlPart);
  const r = await cdpCall(t.webSocketDebuggerUrl, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture });
  if (r.exceptionDetails) throw new Error('page exception: ' + JSON.stringify(r.exceptionDetails.text || r.exceptionDetails));
  return r.result ? r.result.value : undefined;
}

// ── Process / window helpers ──────────────────────────────────────────────────
function launch(userDataDir, args, port) {
  const argv = [`--userdata=${userDataDir}`];
  if (port) argv.push(`--remote-debugging-port=${port}`);
  argv.push(...args);
  const cp = spawn(EXE, argv, { stdio: 'ignore', detached: false });
  cp.on('error', (e) => console.error('spawn error', e.message));
  return cp;
}

function ps(script, args = []) {
  try {
    return execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], { encoding: 'utf8', timeout: 20000 }).trim();
  } catch (e) {
    const out = ((e.stdout || '') + (e.stderr || '')).trim();
    if (process.env.PELIX_DEBUG) console.error('[ps error] ' + script + ': ' + out);
    return out;
  }
}

function sendKeys(pid, keys) { return ps(SEND_KEYS, ['-TargetPid', String(pid), '-Keys', keys]); }

function windowInfo(pid) {
  const out = ps(path.join(__dirname, 'window-info.ps1'), ['-TargetPid', String(pid)]);
  try { return JSON.parse(out); } catch (_) { return { hwnd: 0, title: '', width: 0, height: 0, x: 0, y: 0 }; }
}

function closeGracefully(pid, timeoutMs = 15000) {
  return new Promise((resolve) => {
    ps(path.join(__dirname, 'close-window.ps1'), ['-TargetPid', String(pid)]);
    const end = Date.now() + timeoutMs;
    const timer = setInterval(() => {
      let alive = true;
      try { process.kill(pid, 0); } catch (_) { alive = false; }
      if (!alive) { clearInterval(timer); resolve(true); }
      else if (Date.now() > end) { clearInterval(timer); resolve(false); }
    }, 200);
  });
}

function countProcesses(exePath) {
  // Counts the prototype main process + CEF subprocesses that were started from this exe directory.
  const out = ps(path.join(__dirname, 'count-procs.ps1'), ['-ExePath', exePath]);
  try { return JSON.parse(out); } catch (_) { return { main: -1, sub: -1, list: [] }; }
}

const waitForPage = (port, pred, timeout = 20000) => waitFor(async () => {
  const pages = pageTargets(await targets(port));
  return pages.find(pred) || null;
}, timeout);

(async () => {
  if (!fs.existsSync(EXE)) { console.error('prototype exe not found: ' + EXE); process.exit(2); }
  const exeDir = path.dirname(EXE);
  const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'pelix-proto-'));
  const ud = path.join(ROOT, 'userdata');
  const { server, port: webPort } = await startServer();
  const base = `http://127.0.0.1:${webPort}`;
  const children = [];
  const logs = (...a) => console.log(...a);

  logs('PELIX prototype smoke test');
  logs('exe: ' + EXE);
  logs('temp userdata: ' + ud);

  try {
    // ── 1. Cold start, own window, new tab page ─────────────────────────────
    let cp = launch(ud, ['--no-restore'], 9401); children.push(cp);
    const nt = await waitForPage(9401, (t) => t.url.includes('newtab.html'), 25000);
    check('cold start: Chromium launches and the new-tab page loads', !!nt, nt ? nt.url : 'no page target');
    if (!nt) throw new Error('prototype did not start');
    const win = windowInfo(cp.pid);
    check('own Windows shell window (native WinForms + Chromium child)', win.hwnd !== 0 && win.width >= 1000 && win.height >= 700, JSON.stringify(win));
    logs('  window: ' + JSON.stringify(win));
    const ua = await evalInPage(9401, 'newtab.html', 'navigator.userAgent');
    check('page runs in Chromium 158 (UA-reduced UA string)', /Chrome\/158\.0\./.test(ua || ''), ua);
    const ver1 = await (await fetch('http://127.0.0.1:9401/json/version')).json();
    logs('  CDP /json/version: ' + JSON.stringify(ver1).slice(0, 220));
    check('CDP reports the full embedded Chromium build 158.0.8127.108', /158\.0\.8127\.108/.test(JSON.stringify(ver1)));
    const logoOk = await evalInPage(9401, 'newtab.html', '(()=>{const i=document.querySelector("img.logo");return !!i && i.complete && i.naturalWidth>0})()');
    check('new tab shows the official PELIX logo', logoOk === true);

    // ── 2. Navigation through the real omnibox (Ctrl+L → type → Enter) ──────
    sendKeys(cp.pid, '^l');
    await sleep(250);
    sendKeys(cp.pid, `${base}/page1{ENTER}`);
    const p1 = await waitForPage(9401, (t) => t.url === `${base}/page1`, 20000);
    check('omnibox: typed URL navigates to the site (Ctrl+L, Enter)', !!p1);
    await sleep(600);
    const p1body = await evalInPage(9401, '/page1', 'document.getElementById("h").textContent');
    check('site content rendered', p1body === 'PELIX local page1', String(p1body));
    const win2 = windowInfo(cp.pid);
    check('window title follows the page title', /Page page1/.test(win2.title) && /PELIX/.test(win2.title), win2.title);

    // ── 3. HTTPS site ───────────────────────────────────────────────────────
    sendKeys(cp.pid, '^l'); await sleep(200);
    sendKeys(cp.pid, 'https://example.com/{ENTER}');
    const ex = await waitForPage(9401, (t) => /^https:\/\/example\.com\/?$/.test(t.url), 30000);
    check('HTTPS navigation to example.com works', !!ex, ex ? ex.url : 'no target');
    if (ex) {
      const exTitle = await waitFor(async () => {
        const v = await evalInPage(9401, 'example.com', 'document.title');
        return /Example Domain/i.test(v || '') ? v : null;
      }, 15000);
      check('HTTPS page rendered with a title', !!exTitle, String(exTitle));
    }

    // ── 4. Tabs: Ctrl+T, switch via Ctrl+Tab, close via Ctrl+W ──────────────
    sendKeys(cp.pid, '^t');
    const nt2 = await waitFor(async () => (pageTargets(await targets(9401)).filter((t) => t.url.includes('newtab.html'))[0] || null), 15000);
    check('Ctrl+T creates a new tab (new-tab page)', !!nt2);
    const tabCount1 = pageTargets(await targets(9401)).length;
    check('background tab stays alive while a new tab is active', tabCount1 === 2, 'pages=' + tabCount1);
    await sleep(300);
    sendKeys(cp.pid, '^l'); await sleep(200);
    sendKeys(cp.pid, `${base}/page2{ENTER}`);
    const p2 = await waitForPage(9401, (t) => t.url === `${base}/page2`, 20000);
    check('second tab navigates independently', !!p2);
    await sleep(500);
    sendKeys(cp.pid, '^+{TAB}'); // Ctrl+Shift+Tab → previous tab (example.com)
    await sleep(500);
    const w3 = windowInfo(cp.pid);
    check('Ctrl+Shift+Tab switches to the previous tab (title updates)', /Example Domain/i.test(w3.title), w3.title);
    sendKeys(cp.pid, '^w');
    await sleep(700);
    const countAfterClose = pageTargets(await targets(9401)).length;
    check('Ctrl+W closes the active tab and destroys its page', countAfterClose === 1, 'pages=' + countAfterClose);
    const w4 = windowInfo(cp.pid);
    check('remaining tab becomes active after closing (Page page2)', /Page page2/.test(w4.title), w4.title);

    // ── 5. window.open / target=_blank goes to a new tab, never a bare popup ─
    sendKeys(cp.pid, '^l'); await sleep(200);
    sendKeys(cp.pid, `${base}/popup{ENTER}`);
    await waitForPage(9401, (t) => t.url === `${base}/popup`, 20000);
    await sleep(500);
    await evalInPage(9401, '/popup', 'document.getElementById("b").click()', true); // userGesture: a real click arms window.open
    const opened = await waitForPage(9401, (t) => t.url === `${base}/opened`, 15000);
    check('window.open opens in a new PELIX tab', !!opened);
    const pagesNow = pageTargets(await targets(9401));
    check('popup did not create an extra top-level window (2 tab pages only)', pagesNow.length === 2, 'pages=' + pagesNow.length);

    // ── 6. Cookies + localStorage are written from a real page ─────────────
    sendKeys(cp.pid, '^l'); await sleep(200);
    sendKeys(cp.pid, `${base}/setcookie{ENTER}`);
    await waitForPage(9401, (t) => t.url === `${base}/setcookie`, 20000);
    await sleep(900);
    const ck = await evalInPage(9401, '/setcookie', 'document.cookie + "|" + localStorage.getItem("pelixKey")');
    check('page can set cookies and localStorage', /protoA=1/.test(ck || '') && /stored-42/.test(ck || ''), String(ck));

    // ── 7. GPU is really used ──────────────────────────────────────────────
    const version = await (await fetch('http://127.0.0.1:9401/json/version')).json();
    try {
      const info = await cdpCall(version.webSocketDebuggerUrl, 'SystemInfo.getInfo', {});
      const gpu = info && info.gpu ? info.gpu : {};
      const devs = (gpu.devices || []).map((d) => `${d.vendorString || d.vendorId} ${d.deviceString || d.deviceId}`);
      const feats = (gpu.featureStatus || {});
      logs('  GPU devices: ' + JSON.stringify(devs));
      check('GPU process reports a hardware device (GeForce GTX 950)', devs.some((d) => /NVIDIA|GTX|GeForce/i.test(d)), devs.join('; '));
      check('GPU compositing/rasterization feature status available', typeof feats.gpu_compositing === 'string', JSON.stringify(feats).slice(0, 160));
    } catch (e) {
      check('GPU process reports a hardware device (GeForce GTX 950)', false, e.message);
    }

    // ── 8. Session persisted to disk ───────────────────────────────────────
    await sleep(1500);
    const sessPath = path.join(ud, 'profiles', 'p-main', 'session.json');
    const sess = fs.existsSync(sessPath) ? JSON.parse(fs.readFileSync(sessPath, 'utf8')) : null;
    check('session.json written for the active profile', !!sess && Array.isArray(sess.tabs));
    if (sess) {
      check('session has 2 tabs with real URLs (popup opener + setcookie)', sess.tabs.length === 2 && sess.tabs.some((t) => t.url === `${base}/setcookie`) && sess.tabs.some((t) => t.url === `${base}/popup`), JSON.stringify(sess.tabs.map((t) => t.url)));
      check('session stores window bounds', !!sess.bounds && sess.bounds.width >= 1000 && sess.bounds.height >= 700, JSON.stringify(sess.bounds));
    }

    // ── 9. Clean shutdown ──────────────────────────────────────────────────
    const closed = await closeGracefully(cp.pid, 20000);
    check('window close exits the browser process cleanly', closed);
    await sleep(800);
    const left = countProcesses(path.join(exeDir, PROC_NAME + '.exe'));
    check('no CEF child processes survive shutdown', left.main === 0 && left.sub === 0, JSON.stringify(left.list));
    const logText = await waitFor(() => {
      const p = path.join(ud, 'logs', 'proto.log');
      const txt = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
      return /exited cleanly code=0/.test(txt) ? txt : null;
    }, 5000, 150) || '';
    check('clean exit logged', /exited cleanly code=0/.test(logText));
    check('startup logged CEF/Chromium versions', /cef=r158\.|chromium=158\.0\.8127\.108/.test(logText));

    // ── 10. Relaunch: session restore + cookies survive ────────────────────
    cp = launch(ud, [], 9402); children.push(cp);
    const restored = await waitForPage(9402, (t) => t.url === `${base}/setcookie`, 25000);
    check('relaunch restores the session: previously active tab (setcookie) loads', !!restored, restored ? restored.url : 'no restored page');
    await sleep(900);
    const restoredCount = pageTargets(await targets(9402)).length;
    check('restored inactive tab is lazy: only the active page is loaded at startup', restoredCount === 1, 'pages=' + restoredCount);
    // The restored page was loaded from scratch by Chromium with the persisted profile storage.
    sendKeys(cp.pid, '^l'); await sleep(200);
    sendKeys(cp.pid, `${base}/getcookie{ENTER}`);
    const gc = await waitForPage(9402, (t) => t.url === `${base}/getcookie`, 20000);
    check('post-restore navigation via Ctrl+L reaches /getcookie', !!gc);
    if (!gc) throw new Error('no /getcookie page');
    await sleep(700);
    const ck2 = await evalInPage(9402, '/getcookie', 'document.cookie + "|" + localStorage.getItem("pelixKey")');
    check('Chromium storage persisted: cookie + localStorage visible after restart', /protoA=1/.test(ck2 || '') && /stored-42/.test(ck2 || ''), String(ck2));
    // Switching to the restored background tab (the /popup tab saved at index 0) creates its view on demand.
    sendKeys(cp.pid, '^+{TAB}');
    const lazyTab = await waitForPage(9402, (t) => t.url === `${base}/popup`, 15000);
    check('Ctrl+Shift+Tab activates the restored background tab and loads it lazily', !!lazyTab, lazyTab ? lazyTab.url : 'no lazy tab');
    const w5 = windowInfo(cp.pid);
    check('window bounds restored (~1280x800 logical)', Math.abs(w5.width - 1280) <= 2 && Math.abs(w5.height - 800) <= 2, JSON.stringify(w5));
    const closed2 = await closeGracefully(cp.pid, 20000);
    check('second clean shutdown', closed2);

    // ── 11. Profile isolation ──────────────────────────────────────────────
    cp = launch(ud, ['--profile=p-second', '--no-restore'], 9403); children.push(cp);
    await waitForPage(9403, (t) => t.url.includes('newtab.html'), 25000);
    sendKeys(cp.pid, '^l'); await sleep(200);
    sendKeys(cp.pid, `${base}/getcookie{ENTER}`);
    await waitForPage(9403, (t) => t.url === `${base}/getcookie`, 20000);
    await sleep(600);
    const ck3 = await evalInPage(9403, '/getcookie', 'document.cookie + "|" + localStorage.getItem("pelixKey")');
    check('second profile is isolated: no cookies/localStorage from the first profile', ck3 === '|null', String(ck3));
    const reg = fs.existsSync(path.join(ud, 'profiles.json')) ? JSON.parse(fs.readFileSync(path.join(ud, 'profiles.json'), 'utf8')) : null;
    check('profiles.json lists both profiles, active switched to the launched one', !!reg && reg.profiles.length === 2 && reg.activeProfileId === 'p-second', JSON.stringify(reg && reg.profiles.map((p) => p.id)));
    check('per-profile Chromium cache directories exist', fs.existsSync(path.join(ud, 'profiles', 'p-main', 'cef', 'cache')) && fs.existsSync(path.join(ud, 'profiles', 'p-second', 'cef', 'cache')));
    await closeGracefully(cp.pid, 20000);

    // ── 12. Private window does not persist cookies ────────────────────────
    cp = launch(ud, ['--private'], 9404); children.push(cp);
    await waitForPage(9404, (t) => t.url.includes('newtab.html'), 25000);
    sendKeys(cp.pid, '^l'); await sleep(200);
    sendKeys(cp.pid, `${base}/setcookie{ENTER}`);
    await waitForPage(9404, (t) => t.url === `${base}/setcookie`, 20000);
    await sleep(800);
    const ck4 = await evalInPage(9404, '/setcookie', 'document.cookie');
    check('private window works and accepts session cookies', /protoA=1/.test(ck4 || ''), String(ck4));
    const privWin = windowInfo(cp.pid);
    check('private window title marks privacy mode', /Приватное окно/.test(privWin.title), privWin.title);
    await closeGracefully(cp.pid, 20000);
    // The throwaway partition is burned right after exit (in-process already, or by a short-lived hidden clean-up child).
    const privRootDir = path.join(ud, 'private-sessions');
    const privGone = await waitFor(() => !fs.existsSync(privRootDir) || fs.readdirSync(privRootDir).length === 0, 8000, 150);
    check('private on-disk partition is deleted when the private window closes', !!privGone, JSON.stringify(fs.existsSync(privRootDir) ? fs.readdirSync(privRootDir) : []));
    cp = launch(ud, ['--private'], 9405); children.push(cp);
    await waitForPage(9405, (t) => t.url.includes('newtab.html'), 25000);
    sendKeys(cp.pid, '^l'); await sleep(200);
    sendKeys(cp.pid, `${base}/getcookie{ENTER}`);
    await waitForPage(9405, (t) => t.url === `${base}/getcookie`, 20000);
    await sleep(600);
    const ck5 = await evalInPage(9405, '/getcookie', 'document.cookie + "|" + localStorage.getItem("pelixKey")');
    check('new private window has no persisted cookies from the previous private session', ck5 === '|null', String(ck5));
    check('private mode does not write a session.json into a profile', !fs.existsSync(path.join(ud, 'profiles', 'p-main', 'session.json.private')));
    await closeGracefully(cp.pid, 20000);

    await sleep(1000);
    const finalProcs = countProcesses(path.join(exeDir, PROC_NAME + '.exe'));
    check('no prototype processes remain after the whole run', finalProcs.main === 0 && finalProcs.sub === 0, JSON.stringify(finalProcs.list));

    const protoLog = fs.readFileSync(path.join(ud, 'logs', 'proto.log'), 'utf8');
    check('no UI/AppDomain exceptions were logged during the run', !/exception/i.test(protoLog), (protoLog.match(/.*exception.*/i) || [''])[0].slice(0, 200));
    logs('  log tail: ' + protoLog.split(/\r?\n/).filter(Boolean).slice(-3).join(' | '));
  } catch (err) {
    failed++;
    failures.push('fatal: ' + (err && err.stack ? err.stack : err));
    console.error('FATAL', err);
    try { const lg = path.join(ud, 'logs', 'proto.log'); if (fs.existsSync(lg)) console.error('--- proto.log tail ---\n' + fs.readFileSync(lg, 'utf8').split(/\r?\n/).slice(-25).join('\n')); } catch (_) {}
  } finally {
    for (const c of children) { try { if (c && c.exitCode === null) c.kill(); } catch (_) {} }
    server.close();
    // best-effort cleanup of stray prototype processes started from this exe, then temp dir
    try { ps(path.join(__dirname, 'kill-proto.ps1'), ['-ExePath', path.join(exeDir, PROC_NAME + '.exe')]); } catch (_) {}
    await sleep(500);
    try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch (_) {}
    if (process.env.PELIX_KEEP) console.log('kept temp dir: ' + ROOT);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) { console.log('Failures:\n - ' + failures.join('\n - ')); process.exit(1); }
  process.exit(0);
})();
