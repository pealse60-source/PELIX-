'use strict';
// A profile context with all live services wired to one persistent Chromium session.
const path = require('path');
const { ProfileContext } = require('./profile');
const { FilterListManager, HostBlocklist } = require('./adblock/lists');
const { NetworkController } = require('./network');
const { DownloadManager } = require('./downloads');
const { ExtensionManager } = require('./extensions');
const { attachProtocols } = require('./protocols');
const { PasswordVault } = require('./passwords');
const { MusicService } = require('./music');
const { SessionStore } = require('./session-store');
const { Translator, ScreenshotService, WeatherService } = require('./services');
const { MediaLibrary } = require('./media');
const { log } = require('./logger');

class AppProfileContext extends ProfileContext {
  constructor(appCtx, meta) {
    super(appCtx.userDataDir, meta);
    this.app = appCtx;
    this.windowManager = appCtx.windows;

    this.filters = new FilterListManager(path.join(this.dir, 'filters'));
    this.blocklist = new HostBlocklist(path.join(this.dir, 'blocklist.json'));

    // Every workspace keeps its own site data: cookies, logins, cache and storage live in a
    // separate Chromium partition, so two workspaces never share an account on the same site.
    this.workspaceSessions = new Map();
    this.workspaceNetworks = new Map();

    this.network = new NetworkController(this, this.session, { isPrivate: false });
    this.downloads = new DownloadManager(this);
    this.downloads.attachSession(this.session);
    this.extensions = new ExtensionManager(this);
    this.passwords = new PasswordVault(path.join(this.dir, 'passwords.json'), {
      autoLockMinutes: (() => { const n = Number(this.settings.get('passwords.autoLockMinutes', 10)); return Number.isFinite(n) ? Math.max(0, Math.min(240, n)) : 10; })()
    });
    this.music = new MusicService(this);
    this.translator = new Translator(this);
    this.screenshot = new ScreenshotService(this);
    this.weather = new WeatherService(this);
    this.mediaLib = new MediaLibrary(this);
    this.sessionStore = new SessionStore(this, {
      takeSnapshot: () => appCtx.windows.takeSnapshot(this),
      restoreSnapshot: (snap) => appCtx.windows.restoreSnapshot(this, snap)
    });

    this._wireEvents();
  }

  _bump() { if (this.app && this.app.windows) this.app.windows.broadcastState(); }

  /**
   * Session for a workspace. The default workspace keeps the original profile partition so
   * existing logins survive; every other workspace gets `persist:profile-<id>-ws-<wsId>`.
   */
  sessionForWorkspace(wsId) {
    const id = String(wsId || 'default');
    if (!id || id === 'default') return this.session;
    const cached = this.workspaceSessions.get(id);
    if (cached) return cached;
    const { session } = require('electron');
    const ses = session.fromPartition(`persist:profile-${this.id}-ws-${id}`);
    try { attachProtocols(ses, { getCtx: () => this }); } catch (err) { log().warn('workspace protocol attach failed', err.message); }
    try {
      const net = new NetworkController(this, ses, { isPrivate: false });
      net.on('blocked', () => this._bump());
      net.on('policy-changed', () => this.applyNetworkPolicyToTabs());
      this.workspaceNetworks.set(id, net);
    } catch (err) { log().warn('workspace network setup failed', err.message); }
    try { this.downloads.attachSession(ses); } catch (err) { log().warn('workspace downloads attach failed', err.message); }
    this.workspaceSessions.set(id, ses);
    try {
      for (const record of this.extensions.installed) {
        if (record.enabled) this.extensions.loadIntoSession(record, ses);
      }
    } catch (err) { log().warn('workspace extensions load failed', err.message); }
    return ses;
  }

  /** Drop a deleted workspace's partition: logins, cookies and cache go with it. */
  async disposeWorkspaceSession(wsId) {
    const id = String(wsId || '');
    if (!id || id === 'default') return;
    const ses = this.workspaceSessions.get(id);
    this.workspaceSessions.delete(id);
    this.workspaceNetworks.delete(id);
    if (ses) {
      try { await ses.clearStorageData(); } catch (_) {}
      try { await ses.clearCache(); } catch (_) {}
    }
    const dir = path.join(this.app ? this.app.userDataDir : this.userDataDir, 'Partitions', `profile-${this.id}-ws-${id}`);
    setTimeout(() => {
      try { require('fs').rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }); } catch (_) {}
    }, 500).unref?.();
  }

  _wireEvents() {
    for (const evt of ['stats-changed', 'bookmarks-changed', 'history-changed']) this.on(evt, () => this._bump());
    this.downloads.on('changed', () => this._bump());
    this.extensions.on('changed', () => this._bump());
    this.passwords.on('status', () => this._bump());
    this.passwords.on('changed', () => this._bump());
    this.music.on('changed', () => this._bump());
    if (this.app && this.app.hotkeys) this.app.hotkeys.on('changed', () => this._bump());
    this.network.on('blocked', () => this._bump());
    this.network.on('policy-changed', () => { this.applyNetworkPolicyToTabs(); });
    this.on('settings-changed', (p, v, old) => this._onSettingsChanged(p, v, old));
  }

  _onSettingsChanged(p, v, old) {
    if (p === 'passwords.autoLockMinutes') this.passwords.setAutoLockMinutes(Number(v) || 0);
    if (p === 'language') this._bump();
    if (p.startsWith('privacy.')) {
      if (p === 'privacy.adblockEnabled' || p === 'privacy.cosmetic' || p === 'privacy.whitelist') {
        this.network.emit('policy-changed');
      }
    }
    if (p === 'performance.activeProfile' || p === 'performance.profiles' || p === 'performance.memoryGuard') {
      if (this.app && this.app.perf) this.app.perf.applyToAllTabs();
    }
    if (p === 'layout.tabPosition' || p === 'layout.verticalTabsWidth' || p === 'layout.sidebar' || p === 'layout.bookmarksBar' || p === 'layout.musicBar') {
      for (const c of this.app.windows.controllersForContext(this)) c.layout();
    }
    if (p === 'layout.autoGroupBySite' && v) {
      for (const c of this.app.windows.controllersForContext(this)) c.tabs.applyAutoGroupAll();
    }
    if ((p.startsWith('gameMode.') || p === 'performance.gameBindings') && this.app.game) this.app.game.configure();
    if (p === 'window') { /* no-op */ }
    this._bump();
  }

  /** Re-apply cosmetic filtering and cookie-related policy to already opened tabs. */
  applyNetworkPolicyToTabs() {
    if (!this.app || !this.app.windows) return;
    for (const c of this.app.windows.controllersForContext(this)) {
      for (const tab of c.tabs.all()) {
        if (!tab.wc || tab.wc.isDestroyed()) continue;
        tab.applyCosmetic().catch(() => {});
      }
      c.pushState(true);
    }
  }

  async runAutoUpdates() {
    const s = this.settings;
    const tasks = [];
    if (s.get('privacy.adblockEnabled', true) && s.get('privacy.autoUpdateLists', true)) {
      const last = Number(s.get('privacy.lastFilterUpdate', 0)) || 0;
      if (Date.now() - last > 24 * 60 * 60 * 1000) {
        tasks.push((async () => {
          const res = await this.filters.update(false);
          if (res.ok) s.set('privacy.lastFilterUpdate', Date.now(), { immediate: true });
          this._bump();
          return res;
        })());
      }
    }
    if (s.get('privacy.blocklistEnabled', true)) {
      const last = Number(s.get('privacy.lastBlocklistUpdate', 0)) || 0;
      if (Date.now() - last > 24 * 60 * 60 * 1000) {
        tasks.push((async () => {
          const res = await this.blocklist.update(false);
          if (res.ok && res.updated) s.set('privacy.lastBlocklistUpdate', Date.now(), { immediate: true });
          return res;
        })());
      } else if (Date.now() - this.blocklist.updatedAt > 24 * 60 * 60 * 1000) {
        tasks.push(this.blocklist.update(false).then((res) => { if (res.ok && res.updated) s.set('privacy.lastBlocklistUpdate', Date.now(), { immediate: true }); return res; }));
      }
    }
    if (tasks.length === 0) return;
    const results = await Promise.allSettled(tasks);
    for (const r of results) if (r.status === 'rejected') log().warn('background update failed', r.reason && r.reason.message);
  }

  dispose() {
    try { this.sessionStore.stop(); } catch (_) {}
    try { this.downloads.dispose(); } catch (_) {}
    try { this.music.dispose && this.music.dispose(); } catch (_) {}
    try { this.passwords.lock(); } catch (_) {}
    this.flush();
  }
}

module.exports = { AppProfileContext };
