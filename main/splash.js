'use strict';
// First-launch welcome / brand splash. A small frameless local window (pelix://splash) shown while
// the browser starts; the first launch gets an extended localized welcome, later launches a quick brand card.
// No network access, no telemetry. The window is closed by main once the main window is ready + minimum time.
const path = require('path');
const { BrowserWindow, ipcMain, screen } = require('electron');
const { PRELOAD_DIR } = require('./tab');
const { VERSION } = require('./constants');
const { log } = require('./logger');

const ICON_PATH = path.join(__dirname, '..', 'assets', 'brand', 'pelix-icon.ico');

// Localization keys resolved in main and handed to the splash renderer as a flat dictionary.
const SPLASH_KEYS = [
  'splash.aria', 'splash.skip', 'splash.loading', 'splash.welcomeKicker',
  'splash.welcomeTitle', 'splash.welcomeText', 'splash.tipPrivate', 'splash.tipMusic', 'splash.tipStart',
  'splash.stage.init', 'splash.stage.extensions', 'splash.stage.windows', 'splash.stage.services', 'splash.stage.ready'
];

let handlersBound = false;
const active = new Map(); // webContents.id → SplashController

function bindIpc() {
  if (handlersBound) return;
  handlersBound = true;
  ipcMain.handle('pelix:splash-info', (event) => {
    const c = active.get(event.sender.id);
    if (!c) return { ok: false };
    const dict = {};
    for (const key of SPLASH_KEYS) {
      try { dict[key] = c.ctx.t(key); } catch (_) { dict[key] = key; }
    }
    const th = c.ctx.settings.get('theme', {}) || {};
    const mods = c.ctx.settings.get('modules', {}) || {};
    return {
      ok: true, first: c.first, lang: c.ctx.language || 'ru', version: VERSION,
      reduceMotion: th.animations === 'off' || th.animations === 'reduced' || mods.animations === false,
      progress: c.progressState,
      dict
    };
  });
  ipcMain.on('pelix:splash-skip', (event) => {
    const c = active.get(event.sender.id);
    if (c) c.skip();
  });
}

class SplashController {
  constructor(appCtx, { first = false } = {}) {
    bindIpc();
    this.appCtx = appCtx;
    this.ctx = appCtx.ctx;
    this.first = !!first;
    this.minMs = this.first ? 2500 : 1250;
    this.shownAt = Date.now();
    this.closed = false;
    this.skipped = false;
    this.progressState = { percent: 6, stage: 'init' };
    this.win = null;
    this._wcId = -1;
    this._finishTimer = null;
    this._maxTimer = null;
  }

  show(uiSession) {
    const work = screen.getPrimaryDisplay().workArea;
    const width = Math.min(680, Math.max(520, work.width - 40));
    const height = Math.min(500, Math.max(420, work.height - 40));
    const win = new BrowserWindow({
      width, height,
      x: Math.round(work.x + (work.width - width) / 2),
      y: Math.round(work.y + (work.height - height) / 2),
      frame: false, show: false, resizable: false, movable: true, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, backgroundColor: '#07030a', title: 'PELIX', icon: ICON_PATH, roundedCorners: true,
      webPreferences: {
        session: uiSession, preload: path.join(PRELOAD_DIR, 'splash-preload.js'),
        contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
        spellcheck: false, devTools: !this.appCtx.isE2E, backgroundThrottling: false
      }
    });
    this.win = win;
    this._wcId = win.webContents.id;
    active.set(this._wcId, this);
    win.once('ready-to-show', () => {
      if (this.closed || this.skipped) return;
      try { win.show(); win.focus(); } catch (err) { log().warn('Splash show failed', err.message); }
    });
    win.on('closed', () => {
      active.delete(this._wcId);
      this.win = null;
      this._clearTimers();
    });
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.loadURL('pelix://splash/').catch((err) => {
      if (!/ERR_ABORTED/.test(String(err && err.message))) log().warn('Splash load failed', err && err.message);
    });
    // Safety net: never keep the splash longer than 9 s even if startup stalls.
    this._maxTimer = setTimeout(() => this._close(), 9000);
    if (this._maxTimer.unref) this._maxTimer.unref();
    return this;
  }

  /** Real startup progress: percent 0..100 and a stage key localized as splash.stage.<key>. */
  progress(percent, stage) {
    if (this.closed) return;
    const p = Math.max(0, Math.min(100, Number(percent) || 0));
    this.progressState = { percent: p, stage: String(stage || this.progressState.stage || 'init') };
    const wc = this.win && !this.win.isDestroyed() ? this.win.webContents : null;
    if (wc && !wc.isDestroyed()) {
      try { wc.send('pelix:splash-progress', this.progressState); } catch (_) {}
    }
  }

  /** User skip (click / key): hide immediately but keep the window alive until the main window exists. */
  skip() {
    if (this.closed || this.skipped) return;
    this.skipped = true;
    try { if (this.win && !this.win.isDestroyed()) this.win.hide(); } catch (_) {}
    if (this._maxTimer) { try { clearTimeout(this._maxTimer); } catch (_) {} this._maxTimer = null; }
    if (this._readyCalled) this._close();
  }

  /** Called once the main window is ready; closes when the minimum splash duration has elapsed. */
  finish(minMs) {
    if (this.closed) return;
    this._readyCalled = true;
    this.progress(100, 'ready');
    if (this.skipped) { this._close(); return; }
    // Keep the window briefly so the 100% frame is visible even when startup was faster than the minimum.
    const wait = Math.max(280, this.shownAt + (minMs === undefined ? this.minMs : minMs) - Date.now());
    if (this._finishTimer) clearTimeout(this._finishTimer);
    this._finishTimer = setTimeout(() => this._close(), wait);
    if (this._finishTimer.unref) this._finishTimer.unref();
  }

  _clearTimers() {
    if (this._finishTimer) { try { clearTimeout(this._finishTimer); } catch (_) {} this._finishTimer = null; }
    if (this._maxTimer) { try { clearTimeout(this._maxTimer); } catch (_) {} this._maxTimer = null; }
  }

  _close() {
    if (this.closed) return;
    this.closed = true;
    this._clearTimers();
    const win = this.win;
    this.win = null;
    active.delete(this._wcId);
    if (win && !win.isDestroyed()) {
      try { win.removeAllListeners('close'); win.destroy(); } catch (_) { try { win.close(); } catch (_) {} }
    }
  }

  dispose() { this._close(); }
}

function createSplash(appCtx, opts = {}) {
  try {
    if (!appCtx || !appCtx.windows || !appCtx.windows.uiSession) return null;
    const controller = new SplashController(appCtx, opts);
    return controller.show(appCtx.windows.uiSession);
  } catch (err) {
    log().warn('Splash creation failed', err && err.message);
    return null;
  }
}

module.exports = { createSplash, SplashController, SPLASH_KEYS };
