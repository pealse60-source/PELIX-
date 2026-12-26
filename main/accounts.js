'use strict';
// Account chooser (pelix://accounts/): a frameless local window shown at startup before the main
// windows exist, and re-openable from the chrome avatar to switch accounts. No network access.
const path = require('path');
const { BrowserWindow, ipcMain, screen } = require('electron');
const { PRELOAD_DIR } = require('./tab');
const { VERSION, APP_NAME } = require('./constants');
const { log } = require('./logger');

const ICON_PATH = path.join(__dirname, '..', 'assets', 'brand', 'pelix-icon.ico');

// Localization keys resolved in main and handed to the renderer as a flat dictionary.
const ACCOUNT_KEYS = [
  'app.name', 'dialog.cancel', 'window.minimize', 'window.close', 'window.restore', 'window.maximize',
  'accounts.pageTitle', 'accounts.aria', 'accounts.title', 'accounts.subtitle', 'accounts.continue',
  'accounts.remember', 'accounts.rememberHint', 'accounts.create', 'accounts.createHint', 'accounts.createTitle',
  'accounts.createNameLabel', 'accounts.createNamePlaceholder', 'accounts.createColorLabel', 'accounts.createSubmit',
  'accounts.guest', 'accounts.guestDesc', 'accounts.guestBadge', 'accounts.selected', 'accounts.currentBadge',
  'accounts.activeBadge', 'accounts.errorCreate', 'accounts.errorEmpty', 'accounts.error', 'accounts.retry',
  'accounts.loading', 'accounts.defaultName', 'accounts.note'
];
const COLORS = ['#ff2a3d', '#ff7a1a', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6'];

let handlersBound = false;
const active = new Map(); // webContents.id → AccountsWindow
let current = null;
let currentPromise = null;

function bindIpc() {
  if (handlersBound) return;
  handlersBound = true;
  const byEvent = (event) => active.get(event.sender.id) || null;

  ipcMain.handle('pelix:accounts-info', (event) => {
    const w = byEvent(event);
    if (!w) return { ok: false };
    return w.info();
  });

  ipcMain.handle('pelix:accounts-create', (event, payload) => {
    const w = byEvent(event);
    if (!w) return { ok: false, error: 'closed' };
    try {
      const name = String((payload && payload.name) || '').trim().slice(0, 60);
      if (!name) return { ok: false, errorKey: 'accounts.errorEmpty' };
      const color = /^#[0-9a-f]{6}$/i.test(String((payload && payload.color) || '')) ? payload.color : undefined;
      const meta = w.appCtx.profiles.create(name, color);
      return { ok: true, profile: meta, profiles: w.appCtx.profiles.list(), activeId: w.appCtx.profiles.activeId };
    } catch (err) {
      log().warn('Account create failed', err && err.message);
      return { ok: false, errorKey: 'accounts.errorCreate', error: err && err.message };
    }
  });

  ipcMain.handle('pelix:accounts-choose', (event, payload) => {
    const w = byEvent(event);
    if (!w) return { ok: false, error: 'closed' };
    return w.choose(payload || {});
  });

  ipcMain.handle('pelix:accounts-window', (event, payload) => {
    const w = byEvent(event);
    const cmd = payload && payload.cmd;
    if (w && w.win && !w.win.isDestroyed()) {
      if (cmd === 'minimize') w.win.minimize();
      else if (cmd === 'close') w.close();
    }
    return { ok: true };
  });
}

class AccountsWindow {
  constructor(appCtx, opts = {}) {
    bindIpc();
    this.appCtx = appCtx;
    this.mode = opts.mode === 'switch' ? 'switch' : 'startup';
    this.initialRemember = opts.initialRemember === undefined ? false : !!opts.initialRemember;
    this.win = null;
    this._wcId = -1;
    this._resolve = null;
    this._settled = false;
    this._closing = false;
  }

  info() {
    const ctx = this.appCtx.ctx;
    const t = (key) => { try { return ctx.t(key); } catch (_) { return key; } };
    const dict = {};
    for (const key of ACCOUNT_KEYS) dict[key] = t(key);
    const th = ctx.settings.get('theme', {}) || {};
    const mods = ctx.settings.get('modules', {}) || {};
    return {
      ok: true, lang: ctx.language || 'ru', version: VERSION, appName: APP_NAME, dict, colors: COLORS.slice(),
      profiles: this.appCtx.profiles.list(), activeId: this.appCtx.profiles.activeId,
      remember: this.mode === 'switch' ? this.appCtx.profiles.rememberChoice : (this.initialRemember && this.appCtx.profiles.rememberChoice),
      mode: this.mode,
      reduceMotion: th.animations === 'off' || th.animations === 'reduced' || mods.animations === false
    };
  }

  open() {
    if (currentPromise) {
      try { if (this.win && !this.win.isDestroyed()) { this.win.show(); this.win.focus(); } } catch (_) {}
      return currentPromise;
    }
    const work = screen.getPrimaryDisplay().workArea;
    const width = Math.min(900, Math.max(620, work.width - 60));
    const height = Math.min(660, Math.max(520, work.height - 60));
    const win = new BrowserWindow({
      width, height,
      x: Math.round(work.x + (work.width - width) / 2),
      y: Math.round(work.y + (work.height - height) / 2),
      frame: false, show: false, resizable: false, movable: true, minimizable: true, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, backgroundColor: '#07030a', title: APP_NAME, icon: ICON_PATH, roundedCorners: true,
      webPreferences: {
        session: this.appCtx.windows.uiSession, preload: path.join(PRELOAD_DIR, 'accounts-preload.js'),
        contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
        spellcheck: false, devTools: !this.appCtx.isE2E, backgroundThrottling: false
      }
    });
    this.win = win;
    this._wcId = win.webContents.id;
    active.set(this._wcId, this);
    current = this;

    const finish = (result) => {
      if (this._settled) return;
      this._settled = true;
      const resolve = this._resolve;
      this._resolve = null;
      current = null;
      currentPromise = null;
      if (typeof resolve === 'function') resolve(result);
      this.close();
    };
    this._settle = finish;

    currentPromise = new Promise((resolve) => { this._resolve = resolve; });

    win.once('ready-to-show', () => {
      if (this._closing || this._settled) return;
      try { win.show(); win.focus(); } catch (err) { log().warn('Accounts show failed', err && err.message); }
    });
    win.on('closed', () => {
      active.delete(this._wcId);
      if (this.win === win) this.win = null;
      if (current === this) current = null;
      if (!this._settled) {
        this._settled = true;
        const resolve = this._resolve;
        this._resolve = null;
        currentPromise = null;
        if (typeof resolve === 'function') resolve({ cancelled: true });
      }
    });
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.loadURL('pelix://accounts/').catch((err) => {
      if (!/ERR_ABORTED/.test(String(err && err.message))) log().warn('Accounts load failed', err && err.message);
    });
    return currentPromise;
  }

  /** Renderer pressed "Продолжить": guest is never remembered. */
  choose(payload) {
    if (this._settled) return { ok: true };
    const done = (result) => { setTimeout(() => this._settle(result), 40); };
    const remember = !!payload.remember;
    if (payload.guest) { done({ profileId: null, guest: true, remember: false }); return { ok: true, accepted: true, guest: true }; }
    const id = String(payload.id || '');
    const meta = this.appCtx.profiles.get(id);
    if (!meta) return { ok: false, error: 'not_found' };
    done({ profileId: meta.id, guest: false, remember });
    return { ok: true, accepted: true };
  }

  close() {
    if (this._closing) return;
    this._closing = true;
    const win = this.win;
    if (win && !win.isDestroyed()) {
      try { win.removeAllListeners('close'); win.close(); } catch (_) { try { win.destroy(); } catch (_) {} }
    }
  }
}

/** Show the account chooser and resolve with { profileId, guest, remember } or { cancelled: true }. */
function chooseAccount(appCtx, opts = {}) {
  try {
    if (!appCtx || !appCtx.windows || !appCtx.windows.uiSession) return Promise.resolve({ cancelled: true });
    const w = new AccountsWindow(appCtx, opts);
    return w.open();
  } catch (err) {
    log().warn('Account chooser failed', err && err.message);
    return Promise.resolve({ cancelled: true });
  }
}

function closeAccounts() {
  try { if (current) current.close(); } catch (_) {}
}

module.exports = { chooseAccount, closeAccounts, AccountsWindow, ACCOUNT_KEYS, COLORS };
