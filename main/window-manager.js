'use strict';
// Owns all browser windows, the shared UI session and private-window sessions.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { session } = require('electron');
const { BrowserWindowController } = require('./controller');
const { NetworkController } = require('./network');
const { attachProtocols } = require('./protocols');
const { log } = require('./logger');

class WindowManager {
  constructor(appCtx) {
    this.app = appCtx;
    this.controllers = new Map();
    this.uiSession = session.fromPartition('pelix-ui');
    this.nextWindowId = 1;
    this._broadcastTimer = null;
    this._restoring = false;
    this._lastActiveWindowId = null;
    this._permissionHooked = new WeakSet();
  }

  controllersForContext(ctx) {
    return [...this.controllers.values()].filter((c) => c.ctx === ctx && !c.isPrivate);
  }
  getController(id) { return this.controllers.get(id) || null; }
  getControllerForContext(ctx) {
    const c = this._lastActiveWindowId ? this.controllers.get(this._lastActiveWindowId) : null;
    if (c && c.ctx === ctx && !c._closed) return c;
    return this.controllersForContext(ctx)[0] || this.controllers.get(this._lastActiveWindowId) || [...this.controllers.values()][0] || null;
  }
  getActiveController() { return this.getControllerForContext(this.app.ctx); }
  touchController(ctrl) { if (ctrl && !ctrl._closed) this._lastActiveWindowId = ctrl.id; }

  /** Aggregate tab counters for one profile context (used by the system monitor). */
  tabStatsForContext(ctx) {
    let active = 0, sleeping = 0, total = 0, windows = 0;
    for (const c of this.controllers.values()) {
      if (c.ctx !== ctx || c._closed || c.isPrivate) continue;
      windows++;
      for (const t of c.tabs.all()) {
        total++;
        if (t.asleep) sleeping++;
        if (t.id === c.tabs.activeId) active++;
      }
    }
    return { active, sleeping, total, awake: total - sleeping, windows };
  }

  /** Remove leftover one-time private partitions from previous runs. Call before any session is created. */
  static cleanupPrivatePartitions(userDataDir) {
    const partsDir = path.join(userDataDir, 'Partitions');
    let removed = 0;
    try {
      if (!fs.existsSync(partsDir)) return 0;
      for (const name of fs.readdirSync(partsDir)) {
        if (/^(persist:)?private-/.test(name)) {
          try { fs.rmSync(path.join(partsDir, name), { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); removed++; } catch (err) { log().warn('private partition cleanup failed', name, err.message); }
        }
      }
    } catch (err) { log().warn('private partitions cleanup error', err.message); }
    return removed;
  }

  _makePrivateEnv() {
    const ctx = this.app.ctx;
    const allowed = ctx.extensions.getPrivateAllowedRecords();
    const uuid = crypto.randomUUID();
    let partition, dir = null, persistent = false;
    if (allowed.length > 0) {
      // Electron forbids loadExtension() in in-memory sessions, so extensions in private windows use a one-time disk partition.
      partition = `persist:private-${uuid}`;
      dir = path.join(this.app.userDataDir, 'Partitions', `private-${uuid}`);
      persistent = true;
    } else {
      partition = `private-${uuid}`;
    }
    const ses = session.fromPartition(partition);
    attachProtocols(ses, { getCtx: () => this.app.ctx });
    const network = new NetworkController(ctx, ses, { isPrivate: true, privateTag: uuid });
    this.hookNetwork(network);
    ctx.downloads.attachSession(ses, { isPrivate: true });
    return { ses, network, persistent, dir, uuid, allowedExtensions: allowed };
  }

  async createWindow(opts = {}) {
    const ctx = opts.ctx || this.app.ctx;
    const id = this.nextWindowId++;
    let privateEnv = null;
    if (opts.private) privateEnv = this._makePrivateEnv();
    const controller = new BrowserWindowController(this, {
      id, ctx, isPrivate: !!opts.private, privateEnv,
      bounds: opts.bounds, maximized: opts.maximized, restore: opts.restore || null, initialUrl: opts.url || null
    });
    this.controllers.set(id, controller);
    this._lastActiveWindowId = id;
    try {
      await controller.init();
    } catch (err) {
      log().error('Window init failed', err);
      try { if (!controller.win.isDestroyed()) controller.win.destroy(); } catch (_) {}
      throw err;
    }
    return controller;
  }

  onControllerClosed(ctrl) {
    this.controllers.delete(ctrl.id);
    if (this._lastActiveWindowId === ctrl.id) this._lastActiveWindowId = null;
    if (ctrl.privateEnv) this._cleanupPrivate(ctrl);
    else if (ctrl.isPrivate) this._cleanupPrivate(ctrl);
    if (this.controllers.size === 0 && !this._restoring) {
      try { this.app.onAllWindowsClosed(); } catch (err) { log().error('onAllWindowsClosed failed', err); }
    }
  }

  async _cleanupPrivate(ctrl) {
    const env = ctrl.privateEnv;
    if (!env) return;
    try { this.app.ctx.downloads.dropAllPrivate(); } catch (_) {}
    try { if (ctrl.privateNetworkListener) env.network.removeListener('permission-request', ctrl.privateNetworkListener); } catch (_) {}
    try {
      await env.ses.clearStorageData();
      await env.ses.clearCache();
      await env.ses.clearAuthCache();
    } catch (err) { log().warn('private session clear failed', err.message); }
    if (env.dir) {
      setTimeout(() => {
        try { fs.rmSync(env.dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }); } catch (err) { log().warn('private dir cleanup deferred to next launch', env.dir, err.message); }
      }, 500).unref?.();
    }
  }

  broadcastState(immediate = false) {
    if (immediate) { this._flushBroadcast(); return; }
    if (this._broadcastTimer) return;
    this._broadcastTimer = setTimeout(() => { this._broadcastTimer = null; this._flushBroadcast(); }, 60);
    if (this._broadcastTimer.unref) this._broadcastTimer.unref();
  }
  _flushBroadcast() {
    for (const c of this.controllers.values()) {
      try { c.pushState(); } catch (err) { log().warn('pushState failed', err.message); }
    }
  }

  // Interface sound: one short local WAV played by a single chrome renderer (the focused window, else the
  // last active one). Event-to-sound filtering (volume, groups, Game Mode, module gate) lives in PGSounds.
  broadcastSound(event) {
    const ev = String(event || '');
    if (!ev) return;
    let target = null;
    for (const c of this.controllers.values()) {
      if (c._closed || !c.win || c.win.isDestroyed()) continue;
      if (c.win.isFocused()) { target = c; break; }
    }
    if (!target) { const c = this.controllers.get(this._lastActiveWindowId); if (c && !c._closed && c.win && !c.win.isDestroyed()) target = c; }
    if (!target) { for (const c of this.controllers.values()) { if (!c._closed && c.win && !c.win.isDestroyed()) { target = c; break; } } }
    if (target) { try { target._sendToChrome({ type: 'sound', event: ev }); } catch (_) {} }
  }

  findTabByWebContents(wc) {
    for (const c of this.controllers.values()) {
      const tab = c.tabs.all().find((t) => t.wc === wc);
      if (tab) return { controller: c, tab };
    }
    return null;
  }

  findUiByWebContents(wc) {
    for (const c of this.controllers.values()) {
      if (c.chromeView && c.chromeView.webContents === wc) return { controller: c, role: 'chrome' };
      if (c.sideView && c.sideView.webContents === wc) return { controller: c, role: 'side' };
      if (c.overlayView && c.overlayView.webContents === wc) return { controller: c, role: 'overlay' };
    }
    return null;
  }

  /** Extension action popup views are deliberately not part of findUiByWebContents: they cannot call pelix:call. */
  findExtPopupByWebContents(wc) {
    for (const c of this.controllers.values()) {
      if (c._extPopup && c._extPopup.wc === wc) return { controller: c };
    }
    return null;
  }

  /** Route a session permission request to the window that owns the requesting webContents. */
  routePermissionRequest(network, req) {
    let target = null;
    if (req.webContents) {
      const found = this.findTabByWebContents(req.webContents);
      if (found) target = found.controller;
    }
    if (!target) {
      for (const c of this.controllers.values()) {
        if (!c.isPrivate && c.network === network) { target = c; break; }
        if (c.isPrivate && c.network === network) { target = c; break; }
      }
    }
    if (!target) { try { req.respond(false, false); } catch (_) {} return; }
    target.handleNetworkPermissionRequest(req);
  }

  hookNetwork(network) {
    if (this._permissionHooked.has(network)) return;
    this._permissionHooked.add(network);
    network.on('permission-request', (req) => this.routePermissionRequest(network, req));
  }

  // ── Session snapshots ─────────────────────────────────────────
  takeSnapshot(ctx) {
    const windows = [];
    for (const c of this.controllers.values()) {
      if (c.isPrivate || c.ctx !== ctx || c._closed) continue;
      const workspaces = {};
      for (const w of c.tabs.workspaces.list) workspaces[w.id] = c.tabs.snapshot(w.id);
      windows.push({
        bounds: { ...c.win.getBounds() },
        maximized: c.win.isMaximized(),
        fullscreen: c.win.isFullScreen() && !c._fullscreenHtml,
        activeWorkspaceId: c.tabs.activeWorkspaceId,
        workspaces,
        split: c.panes.secondary ? { secondaryTabId: c.panes.secondary, ratio: c.splitRatio, activePane: c.activePane } : null
      });
    }
    return { windows };
  }

  async restoreSnapshot(ctx, snap) {
    this._restoring = true;
    try {
      for (const c of this.controllersForContext(ctx)) {
        c._skipSessionSave = true;
        try { c.win.destroy(); } catch (_) {}
      }
      // Give destroyed windows a tick to unregister.
      await new Promise((r) => setTimeout(r, 120));
      const list = Array.isArray(snap.windows) ? snap.windows : [];
      for (const w of list) {
        await this.createWindow({ ctx, restore: w, bounds: w.bounds, maximized: w.maximized });
      }
      if (list.length === 0) await this.createWindow({ ctx });
    } finally {
      this._restoring = false;
    }
    this.broadcastState(true);
    return { ok: true, windows: this.controllersForContext(ctx).length };
  }
}

module.exports = { WindowManager };
