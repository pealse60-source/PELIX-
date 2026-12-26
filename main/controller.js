'use strict';
// Browser window controller: BaseWindow with layered WebContentsViews.
const path = require('path');
const { BaseWindow, WebContentsView, screen, shell } = require('electron');
const { TabManager } = require('./tab-manager');
const { PRELOAD_DIR } = require('./tab');
const { getHostname, siteKey, displayUrl } = require('./url-utils');
const { APP_NAME, VERSION } = require('./constants');
const { log } = require('./logger');

const ICON_PATH = path.join(__dirname, '..', 'assets', 'brand', 'pelix-icon.ico');

class BrowserWindowController {
  constructor(wm, opts) {
    this.wm = wm;
    this.app = wm.app;
    this.id = opts.id;
    this.ctx = opts.ctx;
    this.isPrivate = !!opts.isPrivate;
    this.privateEnv = opts.privateEnv || null;
    this.session = this.privateEnv ? this.privateEnv.ses : this.ctx.session;
    this.network = this.privateEnv ? this.privateEnv.network : this.ctx.network;
    this.restoreData = opts.restore || null;
    this.initialUrl = opts.initialUrl || null;
    this.restoredIdMap = new Map();

    this.chromeHeight = 112;
    this.sideMetrics = { sideW: 0, vtW: 0, sbW: 0, vertical: false, topH: 0, full: false };
    this._contentArea = { x: 0, y: 0, width: 0, height: 0 };
    this._paneRects = new Map();
    this.panes = { primary: null, secondary: null };
    this.activePane = 0;
    this.splitRatio = 0.5;
    this._visibleIds = new Set();
    this._closed = false;
    this._skipSessionSave = false;
    this._fullscreenHtml = false;
    this._stateTimer = null;
    this._sessionTimer = null;

    this.overlay = null;
    this.overlaySeq = 0;
    this._overlayResolvers = new Map();
    this._suggestions = [];
    this._suggestionInput = '';
    this._omniboxRect = null;
    this._toast = null;
    this._toastSeq = 0;
    this._pendingPermissions = [];
    this._observedSeen = new Set();

    this.tabs = new TabManager(this);

    const saved = this.ctx.settings.get('window', { width: 1440, height: 900 });
    const b = opts.bounds || saved;
    const work = screen.getPrimaryDisplay().workArea;
    const width = Math.max(980, Math.min(b.width || 1440, work.width));
    const height = Math.max(640, Math.min(b.height || 900, work.height));
    const winOpts = {
      width, height, minWidth: 980, minHeight: 620, frame: false, show: false,
      backgroundColor: '#07070a', title: APP_NAME, icon: ICON_PATH
    };
    if (opts.maximized) { winOpts.x = work.x; winOpts.y = work.y; winOpts.width = work.width; winOpts.height = work.height; }
    else if (opts.bounds && opts.bounds.x !== undefined) { winOpts.x = opts.bounds.x; winOpts.y = opts.bounds.y; }
    this.win = new BaseWindow(winOpts);
    if (this.isPrivate) this.win.setTitle(this.ctx.t('window.privateTitle'));
    this._createViews();
    this._bindWindow();
  }

  _createViews() {
    const mk = (url, { transparent = false } = {}) => {
      const view = new WebContentsView({
        webPreferences: {
          session: this.wm.uiSession,
          preload: path.join(PRELOAD_DIR, 'chrome-preload.js'),
          contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
          spellcheck: false, backgroundThrottling: false, devTools: true,
          autoplayPolicy: 'no-user-gesture-required'
        }
      });
      if (transparent) view.setBackgroundColor('#00000000');
      this.win.contentView.addChildView(view);
      const wc = view.webContents;
      wc.setWindowOpenHandler((details) => {
        if (details && /^https?:/i.test(details.url || '')) this.tabs.create({ url: details.url, background: true });
        return { action: 'deny' };
      });
      wc.on('will-navigate', (e) => e.preventDefault());
      wc.on('before-input-event', (event, input) => this.onBeforeInput(wc, input, event, null));
      const loaded = wc.loadURL(url).catch((err) => { if (!/ERR_ABORTED/.test(String(err && err.message))) log().warn('UI view load failed', url, err && err.message); });
      return { view, loaded };
    };
    const side = mk('pelix://chrome/side.html');
    const chrome = mk('pelix://chrome/');
    const overlay = mk('pelix://chrome/overlay.html', { transparent: true });
    this.sideView = side.view;
    this.chromeView = chrome.view;
    this.overlayView = overlay.view;
    this._uiLoaded = Promise.all([side.loaded, chrome.loaded, overlay.loaded]);
    this.sideView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    this.sideView.setVisible(false);
    this.overlayView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    this.overlayView.setVisible(false);
    this.chromeView.setBounds({ x: 0, y: 0, width: 1200, height: this.chromeHeight });
  }

  _bindWindow() {
    const win = this.win;
    win.on('resize', () => { this.layout(); this.pushState(); });
    win.on('maximize', () => { this.layout(); this.pushState(true); });
    win.on('unmaximize', () => { this.layout(); this.pushState(true); });
    win.on('enter-full-screen', () => { this.layout(); this.pushState(true); });
    win.on('leave-full-screen', () => { this._fullscreenHtml = false; this.layout(); this.pushState(true); });
    win.on('focus', () => { this.wm.touchController(this); this.pushState(); });
    win.on('blur', () => { this.closeTransientOverlay(); this.pushState(); });
    win.on('app-command', (event, cmd) => {
      if (cmd === 'browser-backward') { const t = this.tabs.active; if (t) t.goBack(); }
      else if (cmd === 'browser-forward') { const t = this.tabs.active; if (t) t.goForward(); }
    });
    win.on('close', () => {
      if (this.isPrivate || this._skipSessionSave) return;
      try { this.ctx.settings.set('window', { ...this.ctx.settings.get('window', {}), width: win.getBounds().width, height: win.getBounds().height }); } catch (_) {}
      if (this.app._quitting || this.wm._restoring) return;
      // When the last normal window closes, persist a clean snapshot marked as a normal exit.
      const others = this.wm.controllersForContext(this.ctx).filter((c) => c !== this && !c._closed && !c.win.isDestroyed());
      const willBeLast = others.length === 0;
      try { this.ctx.sessionStore.saveNow(willBeLast); } catch (err) { log().warn('session save on close failed', err.message); }
    });
    win.on('closed', () => this._onClosed());
  }

  async _loadPrivateExtensions() {
    const env = this.privateEnv;
    if (!env || !env.allowedExtensions || env.allowedExtensions.length === 0) return;
    for (const rec of env.allowedExtensions) {
      try { await env.ses.extensions.loadExtension(rec.path, { allowFileAccess: false }); log().info('Private extension loaded', rec.name); }
      catch (err) { log().warn('Private extension failed', rec.name, err.message); }
    }
  }

  _restoreTabs() {
    const restore = this.restoreData;
    let restored = 0;
    if (restore && restore.workspaces && typeof restore.workspaces === 'object') {
      for (const w of this.tabs.workspaces.list) {
        const data = restore.workspaces[w.id];
        if (data && Array.isArray(data.tabs) && data.tabs.length) { this.tabs.restoreWorkspace(w.id, data); restored += data.tabs.length; }
      }
      if (restored > 0 && restore.split && restore.split.secondaryTabId) {
        const mappedSecondary = this.restoredIdMap.get(restore.split.secondaryTabId);
        if (mappedSecondary && this.tabs.get(mappedSecondary) && mappedSecondary !== this.tabs.activeId) {
          this.panes.secondary = mappedSecondary;
          this.splitRatio = Math.max(0.25, Math.min(0.75, Number(restore.split.ratio) || 0.5));
          this.activePane = restore.split.activePane === 1 ? 1 : 0;
        }
      }
      if (restored === 0) {
        this.tabs.create({ url: this.initialUrl || this._defaultStartUrl(), active: true });
        restored = 1;
      }
    } else {
      this.tabs.create({ url: this.initialUrl || this._defaultStartUrl(), active: true });
      restored = 1;
    }
    if (restored === 0) this.tabs.create({ url: this._defaultStartUrl(), active: true });
  }

  _defaultStartUrl() {
    if (this.isPrivate) return 'pelix://newtab/';
    const home = this.ctx.settings.get('startup.homepage', 'pelix://newtab/');
    if (typeof home !== 'string' || !/^(https?:|pelix:)/i.test(home)) return 'pelix://newtab/';
    return home.replace(/^pelix:\/\/([a-z-]+)$/i, 'pelix://$1/');
  }

  async init() {
    await this._uiLoaded;
    if (this.isPrivate) await this._loadPrivateExtensions();
    this._restoreTabs();
    this.layout();
    if (!this.win.isDestroyed()) { this.win.show(); if (this.restoredIdMap.size === 0) this.win.focus(); }
    this.pushState(true);
  }

  // ── Layout ────────────────────────────────────────────────────
  layout() {
    if (this._closed || this.win.isDestroyed()) return;
    const bounds = this.win.getContentBounds();
    const W = bounds.width, H = bounds.height;
    if (W <= 0 || H <= 0) return;
    const s = this.ctx.settings.data;
    const full = this.win.isFullScreen() || this._fullscreenHtml;
    const vertical = s.layout.tabPosition === 'left' && !full;
    const sidebarVisible = !!s.layout.sidebar.visible && !full;
    const vtW = vertical ? Math.max(180, Math.min(420, Number(s.layout.verticalTabsWidth) || 240)) : 0;
    const sbW = sidebarVisible ? Math.max(150, Math.min(420, Number(s.layout.sidebar.width) || 216)) : 0;
    const sideW = vtW + sbW;
    const topH = full ? 0 : Math.max(0, Math.min(this.chromeHeight, Math.max(0, H - 120)));
    this.sideMetrics = { sideW, vtW, sbW, vertical, topH, full, W, H };

    // Top chrome strip (to the right of the side column)
    if (full) this.chromeView.setVisible(false);
    else {
      this.chromeView.setVisible(true);
      this.chromeView.setBounds({ x: sideW, y: 0, width: Math.max(0, W - sideW), height: topH });
    }
    // Side column: vertical tabs (from the very top) + sidebar (below top chrome in top-tab mode)
    if (sideW > 0 && !full && W - sideW > 320) {
      const sideY = vertical ? 0 : topH;
      this.sideView.setVisible(true);
      this.sideView.setBounds({ x: 0, y: sideY, width: sideW, height: Math.max(0, H - sideY) });
    } else {
      this.sideView.setVisible(false);
      if (!full && H > 0) this.sideView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }

    const area = { x: sideW, y: topH, width: Math.max(0, W - sideW), height: Math.max(0, H - topH) };
    this._contentArea = area;
    this._paneRects = new Map();
    const visibleIds = new Set();

    if (area.width > 0 && area.height > 0) {
      const primary = this.tabs.active;
      const primaryId = primary && primary.workspaceId === this.tabs.activeWorkspaceId ? primary.id : null;
      if (this.panes.primary !== primaryId) this.panes.primary = primaryId;
      let secondary = this.panes.secondary ? this.tabs.get(this.panes.secondary) : null;
      if (secondary && (secondary.workspaceId !== this.tabs.activeWorkspaceId || !primary || secondary.id === primary.id)) {
        secondary = null; this.panes.secondary = null;
      }
      const placements = [];
      if (primary && secondary) {
        const gap = 6;
        const pw = Math.max(160, Math.floor((area.width - gap) * this.splitRatio));
        const r1 = { x: area.x, y: area.y, width: pw, height: area.height };
        const r2 = { x: area.x + pw + gap, y: area.y, width: Math.max(0, area.width - pw - gap), height: area.height };
        placements.push({ tab: primary, rect: r1 }, { tab: secondary, rect: r2 });
        this._splitterRect = { x: area.x + pw, y: area.y, width: gap, height: area.height };
      } else if (primary) {
        placements.push({ tab: primary, rect: area });
        this._splitterRect = null;
      } else this._splitterRect = null;
      for (const { tab, rect } of placements) {
        this._placeTab(tab, rect);
        visibleIds.add(tab.id);
        this._paneRects.set(tab.id, rect);
      }
    }
    this._visibleIds = visibleIds;

    for (const tab of this.tabs.all()) {
      if (visibleIds.has(tab.id)) continue;
      if (tab.view) {
        try { tab.view.setVisible(false); } catch (_) {}
        // Hidden tabs keep the real content-area viewport (they are just invisible): sites then render their
        // desktop layout in background tabs, which music control and other background features rely on.
        try { tab.view.setBounds({ x: 0, y: 0, width: area.width, height: area.height }); } catch (_) {}
      }
    }
    if (this.overlay) this._applyOverlayBounds();
  }

  _placeTab(tab, rect) {
    if (tab.workspaceId !== this.tabs.activeWorkspaceId) return;
    if (!tab.view || !tab.wc || tab.wc.isDestroyed()) {
      tab.asleep = false;
      tab.ensureView();
    }
    if (!tab.view) return;
    try {
      tab.view.setBounds(rect);
      tab.view.setVisible(true);
    } catch (err) { log().warn('place tab failed', err.message); }
  }

  attachTabView(tab, view) {
    try {
      const children = this.win.contentView.children;
      const idx = children.indexOf(this.overlayView);
      if (idx >= 0) this.win.contentView.addChildView(view, idx);
      else this.win.contentView.addChildView(view);
      view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      view.setVisible(false);
    } catch (err) { log().warn('attachTabView failed', err.message); }
  }

  detachTabView(tab, view) {
    try { this.win.contentView.removeChildView(view); } catch (_) {}
  }

  // ── Tab / pane helpers ────────────────────────────────────────
  tabsChanged() {
    this.layout();
    this.pushState();
    this.scheduleSessionSave();
  }
  tabStateChanged(tab) { this.pushState(); }

  scheduleSessionSave() {
    if (this.isPrivate || this._closed) return;
    if (this._sessionTimer) return;
    this._sessionTimer = setTimeout(() => { this._sessionTimer = null; this.ctx.sessionStore.scheduleSave(); }, 300);
    if (this._sessionTimer.unref) this._sessionTimer.unref();
  }

  paneTabIds() {
    const ids = [];
    const primary = this.tabs.active;
    if (primary && primary.workspaceId === this.tabs.activeWorkspaceId) ids.push(primary.id);
    if (this.panes.secondary) {
      const sec = this.tabs.get(this.panes.secondary);
      if (sec && sec.workspaceId === this.tabs.activeWorkspaceId && sec.id !== (primary && primary.id) && primary) ids.push(sec.id);
    }
    return ids;
  }

  activateTab(id) {
    const tab = this.tabs.get(id);
    if (!tab) return null;
    if (this.panes.secondary && this.panes.secondary === id) { this.focusPane(1); return tab; }
    if (this.panes.secondary) { this.panes.secondary = null; }
    this.activePane = 0;
    this.tabs.setActive(id);
    return tab;
  }

  setSplitSecondary(id, { silent = false } = {}) {
    if (!id) {
      if (!this.panes.secondary) return null;
      this.panes.secondary = null; this.activePane = 0;
      if (!silent) { this.closeTransientOverlay(); this.tabsChanged(); }
      return null;
    }
    const tab = this.tabs.get(id);
    const primary = this.tabs.active;
    if (!tab || !primary || tab.id === primary.id || tab.workspaceId !== primary.workspaceId) return null;
    this.panes.secondary = tab.id;
    this.activePane = 1;
    if (tab.asleep) tab.asleep = false;
    this.tabsChanged();
    try { if (tab.wc && !tab.wc.isDestroyed()) tab.wc.focus(); } catch (_) {}
    return tab;
  }

  startSplit() {
    if (this.panes.secondary) { this.closeSplit(); return null; }
    const primary = this.tabs.active;
    if (!primary) return null;
    const ws = this.tabs.activeWorkspaceId;
    const collapsed = new Set(this.tabs.groups.filter((g) => g.collapsed && g.workspaceId === ws).map((g) => g.id));
    const candidates = this.tabs.inWorkspace(ws).filter((t) => t.id !== primary.id && !(t.groupId && collapsed.has(t.groupId)));
    if (candidates.length === 0) {
      const created = this.tabs.create({ url: 'pelix://newtab/', workspaceId: ws, active: false });
      return this.setSplitSecondary(created.id);
    }
    const idx = candidates.findIndex((t) => t.lastActiveAt < primary.lastActiveAt);
    return this.setSplitSecondary(candidates[0].id);
  }

  closeSplit() {
    if (!this.panes.secondary) return;
    this.panes.secondary = null; this.activePane = 0;
    this.tabsChanged();
  }

  setSplitRatio(ratio) {
    const r = Math.max(0.3, Math.min(0.7, Number(ratio) || 0.5));
    if (Math.abs(r - this.splitRatio) < 0.005) return;
    this.splitRatio = r;
    if (this.panes.secondary) { this.layout(); this.pushState(); this.scheduleSessionSave(); }
  }

  focusPane(index) {
    if (index === 1 && !this.panes.secondary) return;
    this.activePane = index === 1 ? 1 : 0;
    const ids = this.paneTabIds();
    const tab = this.tabs.get(ids[this.activePane]);
    if (tab && tab.wc && !tab.wc.isDestroyed()) tab.wc.focus();
    this.pushState();
  }

  onWorkspaceChanged(wsId) {
    this.panes.secondary = null;
    this.activePane = 0;
    this.closeOverlay(true);
    this.tabs.applyAutoGroupAll();
  }

  onTabRemoved(tab) {
    if (this.panes.secondary === tab.id) { this.panes.secondary = null; this.activePane = 0; }
    this._visibleIds.delete(tab.id);
    this._paneRects.delete(tab.id);
    try { this.app.monitor.setConsumer(`monitor-${tab.id}`, false); } catch (_) {}
    try { if (this.app.perf) this.app.perf.onTabWoken(tab); } catch (_) {}
  }

  onTabFocus(tab) {
    this.wm.touchController(this);
    if (this.overlay && !this.overlay.modal && this.overlay.kind !== 'hud') this.closeOverlay();
  }

  setChromeHeight(height) {
    const h = Math.max(40, Math.min(320, Math.round(Number(height) || 0)));
    if (!h || Math.abs(h - this.chromeHeight) < 1) return;
    this.chromeHeight = h;
    this.layout();
  }

  setOmniboxRect(rect) {
    if (!rect || typeof rect.x !== 'number') return;
    this._omniboxRect = rect;
  }

  setHtmlFullscreen(on) {
    this._fullscreenHtml = !!on;
    try {
      if (on && !this.win.isFullScreen()) this.win.setFullScreen(true);
      else if (!on && this.win.isFullScreen()) this.win.setFullScreen(false);
    } catch (_) {}
    this.layout();
    this.pushState(true);
  }

  onBeforeInput(wc, input, event, tab) {
    if (!input || input.type !== 'keyDown') return;
    const hotkeys = this.app.hotkeys;
    if (hotkeys && hotkeys.captureWcId === wc.id) return; // settings page captures the combo itself
    const action = hotkeys ? hotkeys.match(input) : null;
    if (!action) return;
    if (this.overlay && this.overlay.modal) return;
    event.preventDefault();
    this.runAction(action, { tab: tab || this.tabs.active, wc });
  }

  // ── State ─────────────────────────────────────────────────────
  buildChromeState() {
    const ctx = this.ctx;
    const s = ctx.settings.data;
    const active = this.tabs.active;
    const host = active ? getHostname(active.url) : '';
    const ab = ctx.stats.data.adblock || {};
    const mem = ctx.passwords.status();
    const engineList = require('./url-utils').listEngines(s.search || {});
    const visibleIds = this.paneTabIds();
    return {
      ts: Date.now(),
      windowId: this.id,
      app: {
        name: APP_NAME, version: VERSION, isPrivate: this.isPrivate, isMaximized: this.win.isMaximized(),
        isFullScreen: this.win.isFullScreen(), isFullScreenHtml: this._fullscreenHtml, isFocused: this.win.isFocused(),
        isPackaged: this.app.app.isPackaged, platform: process.platform, arch: process.arch,
        versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node }
      },
      profile: { id: ctx.id, name: this.isPrivate ? ctx.t('window.privateProfile') : ctx.meta.name, color: this.isPrivate ? '#8b5cf6' : ctx.meta.color },
      paths: {
        userData: this.app.userDataDir, profile: ctx.dir, logs: path.join(this.app.userDataDir, 'logs'),
        downloads: ctx.downloads.downloadDir, screenshots: ctx.screenshot.directory
      },
      settings: s,
      engines: engineList,
      metrics: { ...this.sideMetrics, chromeHeight: this.chromeHeight, splitter: this._splitterRect || null },
      media: { sounds: ctx.mediaLib.list('sounds'), wallpapers: ctx.mediaLib.list('wallpapers'), cursors: ctx.mediaLib.list('cursors') },
      tabs: this.tabs.all().map((t) => ({ ...t.snapshot(), isActive: t.id === this.tabs.activeId, isPane: visibleIds.includes(t.id) })),
      activeTabId: this.tabs.activeId,
      panes: { primary: this.panes.primary, secondary: this.panes.secondary, active: this.activePane, ratio: this.splitRatio },
      splitterRect: this._splitterRect || null,
      groups: this.tabs.groups,
      workspaces: this.tabs.workspaces,
      bookmarks: ctx.bookmarks.items,
      downloadsSummary: (() => { const snap = ctx.downloads.getSnapshot(); return { active: snap.activeCount, downloading: snap.downloadingCount, paused: snap.pausedCount, queued: snap.queuedCount }; })(),
      music: ctx.music.state(),
      extensionsCount: ctx.extensions.installed.filter((e) => e.enabled).length,
      stats: {
        blockedTotal: ab.blockedTotal || 0, today: ab.today || 0, cosmeticTotal: ab.cosmeticTotal || 0,
        siteBlocked: (ab.blockedBySite || {})[host] || 0, siteHost: host,
        siteWhitelisted: this.network.isWhitelisted(host), adblockEnabled: !!s.privacy.adblockEnabled,
        filtersLoaded: ctx.filters.engine.networkCount > 0
      },
      filters: ctx.filters.stats(),
      blocklistCount: ctx.blocklist.domains.size,
      game: this.app.game ? this.app.game.state() : null,
      perf: this.app.perf ? this.app.perf.state() : null,
      hotkeys: this.app.hotkeys ? this.app.hotkeys.list() : null,
      passwords: { ...mem },
      canRestoreClosed: this.tabs.closedStack.length > 0,
      overlayOpen: this.overlay ? { kind: this.overlay.kind, modal: !!this.overlay.modal, tag: this.overlay.tag || '' } : null,
      windows: this.app.windows ? [...this.app.windows.controllers.values()].filter((c) => !c._closed).map((c) => {
        const a = c.tabs ? c.tabs.active : null;
        return { id: c.id, title: a ? (a.title || '') : '', url: a ? (a.url || '') : '', profileName: c.isPrivate ? c.ctx.t('window.privateProfile') : (c.ctx.meta ? c.ctx.meta.name : ''), isPrivate: !!c.isPrivate, isActive: c.id === this.id };
      }) : [],
      toast: this._toast ? { ...this._toast } : null,
      hudMonitor: this.overlay && this.overlay.kind === 'hud' && this.app.monitor ? this.app.monitor.peek() : null,
      updates: this.app.updater ? this.app.updater.state() : null
    };
  }

  pushState(immediate = false) {
    if (this._closed) return;
    if (immediate) { if (this._stateTimer) { clearTimeout(this._stateTimer); this._stateTimer = null; } this._sendState(); return; }
    if (this._stateTimer) return;
    this._stateTimer = setTimeout(() => { this._stateTimer = null; this._sendState(); }, 45);
    if (this._stateTimer.unref) this._stateTimer.unref();
  }

  _send(channelPayload) {
    for (const wc of [this.chromeView.webContents, this.sideView.webContents, this.overlayView.webContents]) {
      if (!wc.isDestroyed()) { try { wc.send('pelix:event', channelPayload); } catch (_) {} }
    }
  }

  _sendState() {
    if (this._closed) return;
    const state = this.buildChromeState();
    const payload = { type: 'state', state };
    this._send(payload);
    for (const tab of this.tabs.all()) {
      if (tab.wc && !tab.wc.isDestroyed() && /^pelix:\/\//.test(tab.url)) {
        try { tab.wc.send('pelix:event', payload); } catch (_) {}
      }
    }
    if (this.overlay && (this.overlay.kind === 'downloads' || this.overlay.kind === 'extensions' || this.overlay.kind === 'setup')) this._sendOverlayData();
  }

  // ── Overlay core ──────────────────────────────────────────────
  _overlayData() {
    const o = this.overlay;
    if (!o) return {};
    switch (o.kind) {
      case 'downloads': return this.ctx.downloads.getSnapshot();
      case 'extensions': return this.ctx.extensions.list();
      default: return o.data || {};
    }
  }

  _sendOverlayShow() {
    const o = this.overlay;
    if (!o) return;
    const wc = this.overlayView.webContents;
    if (wc.isDestroyed()) return;
    const payload = {
      type: 'overlay:show', id: o.id, kind: o.kind, modal: !!o.modal, rect: o.rect, size: o.size,
      anchor: o.anchor, data: this._overlayData()
    };
    try { wc.send('pelix:event', payload); } catch (_) {}
  }

  _sendOverlayData() {
    const o = this.overlay;
    if (!o) return;
    const wc = this.overlayView.webContents;
    if (wc.isDestroyed()) return;
    try { wc.send('pelix:event', { type: 'overlay:data', id: o.id, kind: o.kind, data: this._overlayData() }); } catch (_) {}
  }

  _computeOverlayRect() {
    const o = this.overlay;
    const b = this.win.getContentBounds();
    const W = b.width, H = b.height;
    const a = o.anchor || { mode: 'center' };
    let w = Math.max(120, Math.min(o.size.width, W - 8));
    let h = Math.max(40, Math.min(o.size.height, H - 8));
    const m = 6;
    let x = 4, y = 4;
    if (a.mode === 'center') {
      x = Math.round((W - w) / 2);
      y = Math.round((H - h) / 2);
    } else if (a.mode === 'hud') {
      w = Math.min(o.size.width, Math.max(280, W - 24));
      const top = Math.max(8, a.y || 8);
      h = Math.max(120, Math.min(o.size.height, H - top - 10));
      x = W - w - 12;
      y = top;
    } else if (a.mode === 'rect') {
      const r = a.rect || { x: 0, y: 0, width: o.size.width, height: o.size.height };
      x = Math.max(0, Math.round(r.x - 4));
      y = Math.max(0, Math.round(r.y));
      w = Math.max(8, Math.round(r.width) + 8);
      h = Math.max(20, Math.round(r.height));
      return { x, y, width: w, height: h };
    } else {
      // popover: attached to a point/anchor in window coordinates
      if (a.align === 'right') x = a.x - w;
      else if (a.align === 'center') x = a.x - Math.round(w / 2);
      else x = a.x;
      const availBelow = H - a.y - m;
      if (a.above) {
        h = Math.min(h, Math.max(60, a.y - m));
        y = a.y - h;
      } else if (h > availBelow && a.y > H * 0.45) {
        h = Math.min(o.size.height, Math.max(60, a.y - m));
        y = a.y - h;
      } else {
        y = a.y;
        h = Math.min(h, Math.max(60, availBelow));
      }
      x = Math.max(m, Math.min(x, W - w - m));
      y = Math.max(m, Math.min(y, H - h - m));
    }
    return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
  }

  _applyOverlayBounds() {
    if (!this.overlay) {
      try { this.overlayView.setVisible(false); this.overlayView.setBounds({ x: 0, y: 0, width: 0, height: 0 }); } catch (_) {}
      return;
    }
    const rect = this._computeOverlayRect();
    this.overlay.rect = rect;
    try {
      this.overlayView.setBounds(rect);
      this.overlayView.setVisible(true);
      this.overlayView.setBackgroundColor('#00000000');
    } catch (err) { log().warn('overlay bounds failed', err.message); }
  }

  /**
   * setOverlay(kind, { anchor, size, data, modal, focus, focusReturn, onCommand, persistent })
   * anchor: {mode:'center'} | {mode:'popover', x, y, align:'left'|'right'|'center', above?} | {mode:'hud', y}
   */
  setOverlay(kind, opts = {}) {
    if (this.overlay) {
      if (this.overlay.kind === 'hud' && kind !== 'hud') { try { this.app.monitor.setConsumer(`hud-${this.id}`, false); } catch (_) {} }
      this._resolveOverlay(false);
    }
    const overlay = {
      id: ++this.overlaySeq, kind,
      anchor: opts.anchor || { mode: 'center' },
      size: { width: opts.size && opts.size.width ? opts.size.width : 320, height: opts.size && opts.size.height ? opts.size.height : 200 },
      data: opts.data || {},
      modal: !!opts.modal, focus: opts.focus !== false, focusReturn: opts.focusReturn || 'chrome',
      onCommand: opts.onCommand || null, persistent: !!opts.persistent, rect: null
    };
    this.overlay = overlay;
    this._applyOverlayBounds();
    this._sendOverlayShow();
    if (overlay.modal || overlay.focus) {
      try { this.overlayView.webContents.focus(); } catch (_) {}
    }
    this.pushState(true);
    return overlay.id;
  }

  updateOverlay(data) {
    if (!this.overlay) return;
    this.overlay.data = { ...(this.overlay.data || {}), ...(data || {}) };
    this._sendOverlayShow();
  }

  _resolveOverlay(value) {
    const o = this.overlay;
    if (!o) return;
    const resolvers = this._overlayResolvers.get(o.id);
    if (resolvers) {
      this._overlayResolvers.delete(o.id);
      resolvers(value);
    }
  }

  closeOverlay(silent = false) {
    const o = this.overlay;
    if (!o) return;
    this.overlay = null;
    if (o.kind === 'hud') { try { this.app.monitor.setConsumer(`hud-${this.id}`, false); } catch (_) {} }
    this._resolveOverlay(o.kind === 'confirm' ? false : null);
    try { this.overlayView.setVisible(false); this.overlayView.setBounds({ x: 0, y: 0, width: 0, height: 0 }); } catch (_) {}
    if (!silent && !this._closed) {
      this.pushState(true);
      this._restoreFocus(o);
    }
    if (o.kind === 'permission' && this._pendingPermissions.length) {
      setTimeout(() => { try { this._showNextPendingPermission(); } catch (_) {} }, 120);
    }
  }

  _restoreFocus(closedOverlay) {
    try {
      if (this._closed || this.win.isDestroyed()) return;
      if (closedOverlay && closedOverlay.kind === 'hud') return;
      if (closedOverlay && closedOverlay.focusReturn === 'chrome') { this.chromeView.webContents.focus(); return; }
      const ids = this.paneTabIds();
      const tab = this.tabs.get(ids[this.activePane] || ids[0]);
      if (tab && tab.wc && !tab.wc.isDestroyed()) tab.wc.focus();
      else this.chromeView.webContents.focus();
    } catch (_) {}
  }

  /** Close non-modal overlays (menus, popovers, suggestions) but keep dialogs and HUD. */
  closeTransientOverlay() {
    if (!this.overlay) return;
    if (this.overlay.modal || this.overlay.kind === 'hud') return;
    this.closeOverlay(true);
    this.pushState(true);
  }

  onOverlayResize(width, height) {
    if (!this.overlay) return;
    const w = Math.max(120, Math.min(640, Math.round(Number(width) || this.overlay.size.width)));
    const h = Math.max(40, Math.min(4000, Math.round(Number(height) || this.overlay.size.height)));
    const same = Math.abs(w - this.overlay.size.width) < 2 && Math.abs(h - this.overlay.size.height) < 2;
    this.overlay.size = { width: w, height: h };
    if (!same) {
      this._applyOverlayBounds();
      const wc = this.overlayView.webContents;
      if (!wc.isDestroyed()) { try { wc.send('pelix:event', { type: 'overlay:rect', id: this.overlay.id, rect: this.overlay.rect }); } catch (_) {} }
    }
  }

  handleNetworkPermissionRequest(req) {
    this.showPermissionDialog({
      origin: req.origin, key: req.key, mediaTypes: req.details ? req.details.mediaTypes : [],
      onDecide: (allow, remember) => { try { req.respond(allow, remember); } catch (_) {} }
    });
  }

  // ── Toast ─────────────────────────────────────────────────────
  setToast(text, kind = 'info', extra = {}) {
    const toast = { id: ++this._toastSeq, text: String(text || ''), kind, path: extra.path || '', ts: Date.now() };
    this._toast = toast;
    this.pushState(true);
    if (kind === 'error') { try { this._sendToChrome({ type: 'sound', event: 'error' }); } catch (_) {} }
    const timer = setTimeout(() => {
      if (this._toast && this._toast.id === toast.id) { this._toast = null; if (!this._closed) this.pushState(); }
    }, extra.duration || 4500);
    if (timer.unref) timer.unref();
  }

  _onClosed() {
    if (this._closed) return;
    this._closed = true;
    if (this._stateTimer) { clearTimeout(this._stateTimer); this._stateTimer = null; }
    if (this._sessionTimer) { clearTimeout(this._sessionTimer); this._sessionTimer = null; }
    this._resolveOverlay(false);
    if (this._activeNotifs) {
      for (const n of this._activeNotifs.values()) { try { n.close(); } catch (_) {} }
      this._activeNotifs.clear();
    }
    for (const p of this._pendingPermissions || []) { try { if (p && p.onDecide) p.onDecide(false, false); } catch (_) {} }
    for (const tab of this.tabs.all().slice()) {
      try { this.ctx.music.tabClosed(tab.id); } catch (_) {}
      try { this.app.monitor.setConsumer(`monitor-${tab.id}`, false); } catch (_) {}
      try { tab.dispose(); } catch (_) {}
    }
    this.tabs.tabs = [];
    this.wm.onControllerClosed(this);
  }
}

module.exports = { BrowserWindowController, ICON_PATH };
