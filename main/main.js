'use strict';
// PELIX — browser entry point. Everything is local: no telemetry, no hidden network calls.
const path = require('path');
const fs = require('fs');
const { app, session, Menu } = require('electron');

const { APP_NAME, APP_ID, VERSION } = require('./constants');
const { initLogger, log } = require('./logger');
const { setLocaleDir } = require('./i18n');
const { registerSchemes, attachProtocols } = require('./protocols');
const { ProfileManager } = require('./profile');
const { AppProfileContext } = require('./profile-context');
const { WindowManager } = require('./window-manager');
const { SystemMonitor } = require('./system-monitor');
const { PerformanceEngine } = require('./performance');
const { HotkeyManager } = require('./hotkeys');
const { Updater } = require('./services');
const { GameModeService } = require('./game-mode');
const { registerIpc } = require('./ipc');
const { detectService, buildProbeScript } = require('./music');
const { createSplash } = require('./splash');
const { chooseAccount, closeAccounts } = require('./accounts');
require('./controller-ui');
require('./controller-actions');

const APP_ROOT = path.join(__dirname, '..');

// ── Command line ────────────────────────────────────────────────
function parseFlags(argv) {
  const out = { private: false, url: '', profile: '', e2e: false, userData: '', splash: '', accounts: false };
  for (const a of argv.slice(1)) {
    if (a === '--private' || a === '--incognito') out.private = true;
    else if (a === '--accounts' || a === '--pelix-accounts') out.accounts = true;
    else if (a === '--e2e' || a === '--pelix-e2e') out.e2e = true;
    else if (a === '--splash' || a === '--pelix-splash') out.splash = 'auto';
    else if (a.startsWith('--splash=')) out.splash = a.slice('--splash='.length);
    else if (a.startsWith('--pelix-userdata=')) out.userData = a.slice('--pelix-userdata='.length);
    else if (a.startsWith('--url=')) out.url = a.slice('--url='.length);
    else if (a.startsWith('--profile=')) out.profile = a.slice('--profile='.length);
  }
  if (out.url && !/^https?:\/\//i.test(out.url) && !/^pelix:\/\/[a-z-]+\/?$/i.test(out.url)) out.url = '';
  return out;
}

const flags = parseFlags(process.argv);
flags.e2e = flags.e2e || process.env.PELIX_E2E === '1';
const isE2E = flags.e2e;
const userDataDir = path.resolve(flags.userData || process.env.PELIX_USER_DATA_DIR || path.join(app.getPath('appData'), APP_NAME));

// userData must be redirected before the app is ready (locks, cache, sessions, partitions all live here).
fs.mkdirSync(userDataDir, { recursive: true });
app.setName(APP_NAME);
app.setPath('userData', userDataDir);
app.setPath('sessionData', userDataDir);

// Privileged schemes must be registered before the app is ready. Interface sounds are short local WAVs
// played from the chrome renderer on user actions, so Chromium's autoplay gesture gate must not mute them. 
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Memory: one renderer process per site (scheme + host) inside a storage partition, like Chromium's
// process-per-site model, instead of a dedicated renderer for every tab. Tabs of the same site share
// the process (background tabs stay hidden/throttled inside it); tabs of other sites, profiles and
// private windows keep their own processes because they live in different storage partitions.
app.commandLine.appendSwitch('process-per-site');
// Memory: Chromium keeps a spare renderer ready (~100 MB idle) and caches up to six pages for instant
// back/forward. Both only trade RAM for latency, so they are off; tabs, history and back still work.
// A disabled switch coming from the command line (E2E flags) is left alone.
if (!app.commandLine.hasSwitch('disable-features')) {
  app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,BackForwardCache');
}
registerSchemes();
app.setAppUserModelId(APP_ID);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    try {
      const ctrl = global.__pelix && global.__pelix.windows ? global.__pelix.windows.getActiveController() : null;
      if (ctrl && ctrl.win && !ctrl.win.isDestroyed()) {
        if (ctrl.win.isMinimized()) ctrl.win.restore();
        ctrl.win.show();
        ctrl.win.focus();
      }
    } catch (_) { /* ignore */ }
  });
  main();
}

function hardenUiSession(ses) {
  try {
    ses.setPermissionRequestHandler((wc, permission, callback) => {
      callback(permission === 'fullscreen' || permission === 'clipboard-sanitized-write');
    });
    ses.setPermissionCheckHandler((wc, permission) => permission === 'fullscreen' || permission === 'clipboard-sanitized-write');
  } catch (err) { log().warn('UI permission handlers failed', err.message); }
  try { ses.setDisplayMediaRequestHandler((request, callback) => callback({})); } catch (_) {}
  // The browser UI only ever loads its own local schemes. Anything else is blocked here as a second line of defense (CSP is the first).
  try {
    ses.webRequest.onBeforeRequest((details, callback) => {
      const ok = /^(pelix|pelix-media):/i.test(details.url) || /^(devtools|blob|data|about):/i.test(details.url);
      callback(ok ? {} : { cancel: true });
    });
  } catch (err) { log().warn('UI request filter failed', err.message); }
}

// Probe shared by the background poller and the post-command refresh (site selectors + mediaSession + DOM fallbacks).
const MUSIC_PROBE = buildProbeScript();

// Everything except the moving clock: identical values mean only the playback position advanced.
function musicPayloadKey(p) {
  if (!p) return '';
  return JSON.stringify([p.title, p.artist, p.album, !!p.playing, p.artworkSrc || '', p.duration, !!p.mediaFound]);
}

function main() {
  let appCtx = null;
  let musicTimer = null;
  let splash = null;
  let shuttingDown = false;

  process.on('uncaughtException', (err) => { try { log().error('uncaughtException', err); } catch (_) {} });
  process.on('unhandledRejection', (err) => { try { log().warn('unhandledRejection', err && err.message ? err.message : err); } catch (_) {} });

  app.on('web-contents-created', (_e, contents) => {
    try { contents.on('will-attach-webview', (ev) => ev.preventDefault()); } catch (_) {}
  });

  app.whenReady().then(async () => {
    initLogger(path.join(userDataDir, 'logs'));
    setLocaleDir(path.join(APP_ROOT, 'locales'));
    Menu.setApplicationMenu(null);
    log().info(`${APP_NAME} ${VERSION} starting`, { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, e2e: isE2E });

    const removed = WindowManager.cleanupPrivatePartitions(userDataDir);
    if (removed) log().info('Removed stale private partitions', removed);

    // Privileged browser UI session (chrome, side panel, overlay).
    const uiSession = session.fromPartition('pelix-ui');
    attachProtocols(uiSession, { ui: true });
    hardenUiSession(uiSession);

    const profiles = new ProfileManager(userDataDir);
    if (flags.profile && profiles.get(flags.profile)) {
      try { profiles.setActive(flags.profile); } catch (_) {}
    }
    const meta = profiles.activeMeta;

    appCtx = {
      app, appRoot: APP_ROOT, userDataDir, isE2E, argv: flags,
      profiles, windows: null, ctx: null, monitor: null, perf: null, hotkeys: null, updater: null, game: null,
      _quitting: false,
      _shuttingDown: false,
      _startupDone: false,
      get settings() { return this.ctx ? this.ctx.settings : null; },
      t(key, vars) { return this.ctx ? this.ctx.t(key, vars) : String(key); }
    };
    global.__pelix = appCtx;

    appCtx.windows = new WindowManager(appCtx);
    appCtx.ctx = new AppProfileContext(appCtx, meta);
    attachProtocols(appCtx.ctx.session, { getCtx: () => appCtx.ctx });
    appCtx.windows.hookNetwork(appCtx.ctx.network);

    appCtx.monitor = new SystemMonitor(APP_ROOT, appCtx.ctx);
    appCtx.perf = new PerformanceEngine(appCtx.ctx, appCtx.monitor);
    appCtx.hotkeys = new HotkeyManager(appCtx);
    appCtx.updater = new Updater(appCtx);
    appCtx.game = new GameModeService(appCtx);
    registerIpc(appCtx);

    // ── Splash / first-launch welcome (local pelix://splash page, no network) ──
    // Shown before heavier startup work; skipped in E2E unless --splash / --splash=first is passed explicitly.
    const forceSplash = flags.splash;
    const firstLaunch = !appCtx.ctx.settings.get('startup.splashSeen', false);
    const splashFirst = forceSplash === 'first' || forceSplash === '1' ? true : (forceSplash === 'quick' || forceSplash === '0' ? false : firstLaunch);
    if (!isE2E || forceSplash) {
      splash = createSplash(appCtx, { first: splashFirst });
      if (splash) {
        if (!forceSplash) {
          try { appCtx.ctx.settings.set('startup.splashSeen', true, { immediate: true }); } catch (_) {}
        }
        splash.progress(8, 'init');
      }
    }

    // Extensions are loaded before the first window so their popups/options work immediately.
    if (splash) splash.progress(20, 'extensions');
    try { await appCtx.ctx.extensions.loadEnabled(); } catch (err) { log().warn('Extension load failed', err.message); }

    // ── Lifetime hooks ─────────────────────────────────────────
    appCtx.onAllWindowsClosed = () => {
      if (shuttingDown || appCtx._quitting) return;
      shuttingDown = true;
      appCtx._quitting = true;
      app.quit();
    };

    appCtx.shutdown = () => {
      if (appCtx._shuttingDown) return;
      appCtx._shuttingDown = true;
      appCtx._quitting = true;
      try { if (appCtx.ctx) appCtx.ctx.sessionStore.saveNow(true); } catch (err) { log().warn('session save on shutdown failed', err.message); }
      app.quit();
    };

    appCtx.relaunchWithProfile = (id, opts = {}) => {
      try {
        appCtx.profiles.setActive(id);
        if (opts.remember !== undefined) appCtx.profiles.setRemember(!!opts.remember);
      } catch (err) { log().warn('profile switch failed', err.message); return; }
      appCtx._quitting = true;
      try { appCtx.ctx.sessionStore.saveNow(true); } catch (_) {}
      const args = process.argv.slice(1).filter((a) => !a.startsWith('--profile=') && a !== '--private' && !a.startsWith('--url=') && a !== '--accounts' && a !== '--pelix-accounts');
      args.push(`--profile=${id}`);
      app.relaunch({ args });
      app.quit();
    };

    // ── Account chooser (pelix://accounts/) ────────────────────
    // Shown before the first window unless the choice was remembered ("Запомнить выбор").
    // Guest = the existing private window and is never remembered.
    let launchPrivate = !!flags.private;
    const needAccounts = (() => {
      if (flags.private || flags.profile || flags.url) return false;
      if (flags.accounts) return true;
      if (isE2E) return false;
      return !appCtx.profiles.rememberChoice;
    })();
    if (needAccounts) {
      const pick = await chooseAccount(appCtx, { mode: 'startup', initialRemember: false });
      if (pick && !pick.cancelled) {
        if (pick.guest) {
          launchPrivate = true;
        } else if (pick.profileId && pick.profileId !== appCtx.profiles.activeId) {
          appCtx.relaunchWithProfile(pick.profileId, { remember: !!pick.remember });
          return;
        } else {
          try { appCtx.profiles.setRemember(!!pick.remember); } catch (_) {}
        }
      }
      if (splash) { try { splash.dispose(); } catch (_) {} splash = null; }
    }

    // ── Startup windows ────────────────────────────────────────
    if (splash) splash.progress(36, 'windows');
    const ctx = appCtx.ctx;
    const wm = appCtx.windows;
    const startup = ctx.sessionStore.readStartup();
    const wantRestore = !!startup.snapshot && ctx.settings.get('startup.restoreSession', true) && (!startup.crashed || ctx.settings.get('startup.restoreOnCrash', true));
    if (launchPrivate) {
      await wm.createWindow({ ctx, private: true, url: (flags.private && flags.url) || null });
    } else if (wantRestore && !flags.url && !flags.profile) {
      wm._restoring = true;
      try {
        const list = Array.isArray(startup.snapshot.windows) ? startup.snapshot.windows : [];
        for (const w of list) {
          try { await wm.createWindow({ ctx, restore: w, bounds: w.bounds, maximized: !!w.maximized }); }
          catch (err) { log().warn('Window restore failed', err.message); }
        }
        if (wm.controllersForContext(ctx).length === 0) await wm.createWindow({ ctx });
      } finally { wm._restoring = false; }
    } else {
      await wm.createWindow({ ctx, url: flags.url || null });
    }
    // Mark the session as "running" so an unclean shutdown is detected on the next launch.
    try { ctx.sessionStore.saveNow(false); } catch (_) {}
    if (splash) splash.progress(62, 'services');

    appCtx.perf.start();
    appCtx.game.configure();
    ctx.sessionStore.restartTimers();
    if (splash) splash.progress(76, 'services');

    // ── Music now-playing poller (only while a supported music service tab is open) ──
    // Runs every 1.2 s; full state broadcasts happen only when track/state/artwork changes, while the
    // playback position is synced silently in place (the renderer extrapolates it between updates).
    const musicSeen = new Map();
    const probeMusicTab = async (c0, tab, { force = false } = {}) => {
      if (!tab || tab.asleep || !tab.wc || tab.wc.isDestroyed() || !detectService(tab.url)) return;
      let payload = null;
      try { payload = await tab.wc.executeJavaScript(MUSIC_PROBE, true); } catch (_) { return; }
      if (!payload || tab.wc.isDestroyed() || tab.asleep) return;
      const key = musicPayloadKey(payload);
      if (!force && musicSeen.get(tab.id) === key) {
        try { c0.music.syncPosition(tab.id, payload); } catch (_) {}
        return;
      }
      musicSeen.set(tab.id, key);
      try { c0.music.updateFromPage(tab.wc, { ...payload, url: tab.url }, tab); } catch (_) {}
    };
    // Immediate re-probe after a control command so the panel reflects the site's new state without waiting.
    ctx.music.probe = async (tab) => {
      if (!appCtx.ctx || appCtx._quitting || !tab) return;
      // Drop the cached payload so the real page state is always pushed (important after optimistic
      // play/pause toggles: if the site ignored the click, the panel must snap back to reality).
      musicSeen.delete(tab.id);
      await probeMusicTab(appCtx.ctx, tab, { force: true });
    };
    musicTimer = setInterval(async () => {
      try {
        if (!appCtx.ctx || appCtx._quitting) return;
        const c0 = appCtx.ctx;
        if (!c0.music.enabled) { musicSeen.clear(); return; }
        const alive = new Set();
        for (const c of wm.controllers.values()) {
          if (c._closed || c.isPrivate) continue;
          for (const tab of c.tabs.all()) {
            if (tab.asleep || !tab.wc || tab.wc.isDestroyed()) continue;
            if (!detectService(tab.url)) continue;
            alive.add(tab.id);
            await probeMusicTab(c0, tab);
          }
        }
        for (const id of [...musicSeen.keys()]) if (!alive.has(id)) musicSeen.delete(id);
      } catch (_) { /* polling must never break the app */ }
    }, 1200);
    if (musicTimer.unref) musicTimer.unref();
    // Close the splash once windows are up AND the minimum brand/welcome time has passed.
    if (splash) { splash.progress(92, 'ready'); splash.finish(splashFirst ? 2500 : 1250); }

    // ── Optional background network activity (disabled in E2E mode) ──
    if (!isE2E) {
      const t1 = setTimeout(() => { ctx.runAutoUpdates().catch((err) => log().warn('auto updates failed', err.message)); }, 4500);
      if (t1.unref) t1.unref();
      if (ctx.settings.get('updates.autoCheck', false)) {
        const t2 = setTimeout(() => { appCtx.updater.check().catch((err) => log().warn('update check failed', err.message)); }, 25000);
        if (t2.unref) t2.unref();
      }
    }

    appCtx._startupDone = true;
    log().info('Startup complete', { windows: wm.controllers.size });
  }).catch((err) => {
    try { log().error('Startup failed', err); } catch (_) {}
    app.quit();
  });

  app.on('window-all-closed', () => {
    // Startup may briefly replace the splash/account windows; never quit before the main window phase finishes.
    if (!appCtx || !appCtx._startupDone) return;
    if (appCtx.onAllWindowsClosed) appCtx.onAllWindowsClosed();
    else app.quit();
  });

  app.on('before-quit', () => {
    if (!appCtx) return;
    appCtx._quitting = true;
    // Quit initiated while windows are still open (hotkey, menu, OS shutdown): persist a clean snapshot first.
    try {
      if (!appCtx._shuttingDown && appCtx.ctx && appCtx.windows && appCtx.windows.controllersForContext(appCtx.ctx).length > 0) {
        appCtx.ctx.sessionStore.saveNow(true);
      }
    } catch (err) { try { log().warn('session save on quit failed', err.message); } catch (_) {} }
  });

  app.on('will-quit', () => {
    if (musicTimer) { try { clearInterval(musicTimer); } catch (_) {} musicTimer = null; }
    if (splash) { try { splash.dispose(); } catch (_) {} splash = null; }
    if (!appCtx) return;
    try { appCtx.game.dispose(); } catch (_) {}
    try { appCtx.perf.stop(); } catch (_) {}
    try { appCtx.monitor.dispose(); } catch (_) {}
    try { appCtx.ctx.dispose(); } catch (_) {}
    try { log().info(`${APP_NAME} exited cleanly`); } catch (_) {}
  });

  app.on('child-process-gone', (_e, details) => {
    try { log().warn('child-process-gone', { type: details.type, reason: details.reason, exitCode: details.exitCode }); } catch (_) {}
  });
  app.on('render-process-gone', (_e, wc, details) => {
    try { log().warn('render-process-gone', { reason: details.reason, exitCode: details.exitCode }); } catch (_) {}
  });
}
