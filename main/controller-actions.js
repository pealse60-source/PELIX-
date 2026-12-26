'use strict';
// Actions, page services (translation, screenshots, notifications, passwords) of a browser window controller.
const fs = require('fs');
const path = require('path');
const { clipboard, nativeImage, Notification } = require('electron');
const { displayUrl, getHostname, isInternalUrl, buildSearchUrl } = require('./url-utils');
const { isAllowedUrl } = require('./tab');
const { log } = require('./logger');

const proto = require('./controller').BrowserWindowController.prototype;
const APP_ICON = path.join(__dirname, '..', 'assets', 'brand', 'pelix-icon-256.png');

function originOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.origin : '';
  } catch (_) { return ''; }
}

proto._startUrl = function () {
  return this._defaultStartUrl();
};

proto._sendToChrome = function (msg) {
  const wc = this.chromeView && this.chromeView.webContents;
  if (wc && !wc.isDestroyed()) { try { wc.send('pelix:event', msg); } catch (_) {} }
  const swc = this.sideView && this.sideView.webContents;
  if (swc && !swc.isDestroyed()) { try { swc.send('pelix:event', msg); } catch (_) {} }
};

/** Open an arbitrary allowed URL from UI/internal pages. */
proto.openUrl = function (url, { newTab = false } = {}) {
  if (!isAllowedUrl(url)) return false;
  const active = this.tabs.active;
  const isNewTabPage = (t) => !!t && /^pelix:\/\/newtab\/?([?#]|$)/.test(t.url);
  if (isInternalUrl(url)) {
    const samePage = active && active.url.split(/[?#]/)[0] === url.split(/[?#]/)[0];
    if (!newTab && active && (isNewTabPage(active) || samePage)) { active.navigate(url); return true; }
    this.tabs.create({ url, workspaceId: this.tabs.activeWorkspaceId, active: true });
    return true;
  }
  if (newTab || !isNewTabPage(active)) {
    this.tabs.create({ url, workspaceId: this.tabs.activeWorkspaceId, active: true });
  } else {
    active.navigate(url);
  }
  return true;
};

proto.openInternal = function (page, { hash = '', newTab = false } = {}) {
  const url = `pelix://${page}/${hash ? `#${hash}` : ''}`;
  const active = this.tabs.active;
  const isNewTab = active && /^pelix:\/\/newtab\/?([?#]|$)/.test(active.url);
  if (!newTab && active && isNewTab) { active.navigate(url); return active; }
  return this.tabs.create({ url, workspaceId: this.tabs.activeWorkspaceId, active: true });
};

proto.visibleTabsOrdered = function () {
  const ws = this.tabs.activeWorkspaceId;
  const collapsed = new Set(this.tabs.groups.filter((g) => g.collapsed && g.workspaceId === ws).map((g) => g.id));
  return this.tabs.inWorkspace(ws).filter((t) => !(t.groupId && collapsed.has(t.groupId)));
};

proto.toggleBookmark = function (tab) {
  const t = (k, v) => this.ctx.t(k, v);
  tab = tab || this.tabs.active;
  if (!tab || !/^https?:/i.test(tab.url)) { this.setToast(t('bookmark.onlyWeb'), 'error'); return false; }
  const existing = this.ctx.bookmarks.findByUrl(tab.url);
  if (existing) {
    this.ctx.bookmarks.remove(existing.id);
    this.setToast(t('toast.bookmarkRemoved'));
    return false;
  }
  this.ctx.bookmarks.add({ url: tab.url, title: tab.title || displayUrl(tab.url), favicon: tab.favicon });
  this.setToast(t('toast.bookmarkAdded'));
  return true;
};

proto.translatePage = async function (tab) {
  tab = tab || this.tabs.active;
  const t = (k, v) => this.ctx.t(k, v);
  if (!tab || !/^https?:/i.test(tab.url) || !tab.wc || tab.wc.isDestroyed()) { this.setToast(t('translate.unavailable'), 'error'); return; }
  if (!this.ctx.settings.get('modules.translator', true)) { this.setToast(t('translate.disabled'), 'error'); return; }
  const uiLang = this.ctx.language === 'en' ? 'en' : 'ru';
  let pageLang = '';
  try { pageLang = String(await tab.wc.executeJavaScript(`(document.documentElement.lang || '').toLowerCase()`, true) || ''); } catch (_) {}
  const target = pageLang.startsWith(uiLang) ? (uiLang === 'ru' ? 'en' : 'ru') : uiLang;
  this.setToast(t('translate.inProgress'), 'info', { duration: 1800 });
  try {
    const res = await this.ctx.translator.translatePage(tab, target);
    if (res.message === 'text_not_found') { this.setToast(t('translate.noText'), 'error'); return; }
    tab.translated = true;
    tab.translateTarget = target;
    const key = res.failed ? 'translate.donePartial' : 'translate.done';
    this.setToast(t(key, { nodes: res.nodes, failed: res.failed || 0, lang: t(`lang.${target}`) }));
  } catch (err) {
    this.setToast(t('translate.failed', { error: err.message || String(err) }), 'error');
  }
  this.pushState();
};

proto.restoreTranslation = async function (tab) {
  tab = tab || this.tabs.active;
  const t = (k, v) => this.ctx.t(k, v);
  if (!tab || !tab.wc || tab.wc.isDestroyed()) { this.setToast(t('translate.unavailable'), 'error'); return; }
  try {
    const restored = await tab.wc.executeJavaScript(`(function(){ try { if (window.__pelixTr && window.__pelixTr.active) { window.__pelixTr.restore(); return true; } } catch(e){} return false; })()`, true);
    tab.translated = false;
    this.setToast(t(restored ? 'translate.restored' : 'translate.notTranslated'), restored ? 'info' : 'error');
  } catch (err) { this.setToast(String(err.message || err), 'error'); }
  this.pushState();
};

proto.captureScreenshot = async function () {
  const t = (k, v) => this.ctx.t(k, v);
  const tab = this.tabs.active;
  if (!tab || tab.asleep || !tab.wc || tab.wc.isDestroyed()) { this.setToast(t('screenshot.unavailable'), 'error'); return; }
  this.setToast(t('screenshot.working'), 'info', { duration: 1500 });
  try {
    const res = await this.ctx.screenshot.capture(tab);
    try { clipboard.writeImage(nativeImage.createFromPath(res.path)); } catch (_) {}
    this.setToast(t('screenshot.saved', { path: res.path, width: res.width, height: res.height }), 'info', { duration: 7000, path: res.path });
  } catch (err) {
    this.setToast(String(err.message || err), 'error');
  }
};

proto.runAction = async function (action, opts = {}) {
  if (!action) return;
  const tab = opts.tab || this.tabs.active;
  const settings = this.ctx.settings;
  const t = (k, v) => this.ctx.t(k, v);
  const visible = this.visibleTabsOrdered();
  const cycle = (dir) => {
    if (!visible.length) return;
    const idx = visible.findIndex((x) => x.id === this.tabs.activeId);
    const next = visible[(idx + dir + visible.length) % visible.length];
    if (next) this.activateTab(next.id);
  };
  switch (action) {
    case 'newTab':
      this.tabs.create({ url: this._startUrl(), workspaceId: this.tabs.activeWorkspaceId, active: true });
      return;
    case 'closeTab': if (tab) this.tabs.close(tab.id); return;
    case 'restoreTab': this.tabs.restoreClosed(); return;
    case 'nextTab': cycle(1); return;
    case 'prevTab': cycle(-1); return;
    case 'tab1': case 'tab2': case 'tab3': case 'tab4': case 'tab5': case 'tab6': case 'tab7': case 'tab8': case 'tab9': {
      const n = Number(action.slice(3));
      const target = n === 9 ? visible[visible.length - 1] : visible[n - 1];
      if (target) this.activateTab(target.id);
      return;
    }
    case 'duplicateTab': if (tab) this.tabs.duplicate(tab.id); return;
    case 'muteTab': if (tab) this.tabs.mute(tab.id); return;
    case 'newWindow': await this.app.windows.createWindow({ ctx: this.ctx }); return;
    case 'newPrivate': await this.app.windows.createWindow({ ctx: this.ctx, private: true }); return;
    case 'focusAddress': this._sendToChrome({ type: 'focus-omnibox' }); return;
    case 'reload': if (tab) tab.reload(); return;
    case 'hardReload': if (tab) tab.reload(true); return;
    case 'back': if (tab) tab.goBack(); return;
    case 'forward': if (tab) tab.goForward(); return;
    case 'home': if (tab) tab.navigate(this._startUrl()); return;
    case 'zoomIn': if (tab) { tab.setZoomLevel(tab.zoom + 0.5); this.setToast(t('toast.zoom', { percent: Math.round(Math.pow(1.2, tab.zoom) * 100) })); } return;
    case 'zoomOut': if (tab) { tab.setZoomLevel(tab.zoom - 0.5); this.setToast(t('toast.zoom', { percent: Math.round(Math.pow(1.2, tab.zoom) * 100) })); } return;
    case 'zoomReset': if (tab) { tab.setZoomLevel(0); this.setToast(t('toast.zoom', { percent: 100 })); } return;
    case 'bookmark': this.toggleBookmark(tab); return;
    case 'history': this.openInternal('history'); return;
    case 'downloads': this.openInternal('downloads'); return;
    case 'bookmarksManager': this.openInternal('bookmarks'); return;
    case 'settings': this.openInternal('settings'); return;
    case 'easySetup': this.openSetupPanel(); return;
    case 'settings:privacy': this.openInternal('settings', { hash: 'privacy' }); return;
    case 'settings:about': this.openInternal('settings', { hash: 'about' }); return;
    case 'hotkeys': this.openInternal('settings', { hash: 'hotkeys' }); return;
    case 'passwords': this.openInternal('passwords'); return;
    case 'monitor': this.openInternal('monitor'); return;
    case 'musicBar':
      settings.set('layout.musicBar', !settings.get('layout.musicBar', true), { immediate: true });
      return;
    case 'musicFocus': {
      // Bring the tab that currently owns the music state to the front (new tab player widget).
      const cur = this.ctx.music && this.ctx.music.state().current;
      if (cur && cur.tabId && this.tabs.get(cur.tabId)) this.activateTab(cur.tabId);
      return;
    }
    case 'gameMode': {
      if (!this.app.game) return;
      const res = this.app.game.toggleManual();
      if (res && res.ok === false && res.error) this.setToast(res.error, 'error');
      return;
    }
    case 'gameHud': {
      if (!settings.get('modules.monitor', true)) { this.setToast(t('hud.monitorOff'), 'error'); return; }
      this.toggleHud();
      return;
    }
    case 'screenshot': await this.captureScreenshot(); return;
    case 'pip': {
      if (!tab) return;
      const r = await tab.setPictureInPicture();
      if (!r.ok) this.setToast(t(`pip.${r.result || 'error'}`), r.result === 'exited' ? 'info' : 'error');
      return;
    }
    case 'toggleSidebar':
      settings.set('layout.sidebar.visible', !settings.get('layout.sidebar.visible', true), { immediate: true });
      return;
    case 'bookmarksBar':
      settings.set('layout.bookmarksBar', !settings.get('layout.bookmarksBar', true), { immediate: true });
      return;
    case 'splitView': this.startSplit(); return;
    case 'fullscreen': {
      if (this._fullscreenHtml) { this.setHtmlFullscreen(false); return; }
      this.win.setFullScreen(!this.win.isFullScreen());
      return;
    }
    case 'translatePage': await this.translatePage(tab); return;
    case 'extensions': {
      if (this.overlay && this.overlay.kind === 'extensions') { this.closeOverlay(); return; }
      this.openExtensionsPanel(null);
      return;
    }
    case 'exit': this.app.shutdown(); return;
    default: log().debug('unknown action', action);
  }
};

// ── Site notifications (intercepted HTML5 Notification from page-preload) ──
proto._notificationsAllowed = function () {
  const s = this.ctx.settings;
  if (!s.get('modules.notifications', true)) return false;
  if (!s.get('privacy.notificationsEnabled', true)) return false;
  if (this.app.game && this.app.game.state().notificationsSuspended) return false;
  return true;
};

proto._notifPermissionState = function (origin) {
  if (!this._notificationsAllowed()) return 'denied';
  const d = this.network._getDecision(origin, 'notifications');
  if (d === true) return 'granted';
  if (d === false) return 'denied';
  return 'default';
};

proto.ensureNotificationPermission = function (tab, origin) {
  return new Promise((resolve) => {
    const cur = this.network._getDecision(origin, 'notifications');
    if (cur !== undefined) { resolve(!!cur); return; }
    if (!this._notificationsAllowed()) { resolve(false); return; }
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(!!v); } };
    this.showPermissionDialog({
      origin, key: 'notifications', mediaTypes: [],
      onDecide: (allow) => done(allow)
    });
  });
};

proto.requestNotificationPermission = async function (tab) {
  const origin = originOf(tab && tab.url);
  if (!origin) return 'denied';
  if (!this._notificationsAllowed()) return 'denied';
  const cur = this.network._getDecision(origin, 'notifications');
  if (cur !== undefined) return cur ? 'granted' : 'denied';
  const allow = await this.ensureNotificationPermission(tab, origin);
  return allow ? 'granted' : 'denied';
};

proto.handlePageNotification = async function (tab, payload) {
  if (!tab || !tab.wc || tab.wc.isDestroyed()) return { ok: false, reason: 'tab' };
  const origin = originOf(tab.url);
  if (!origin) return { ok: false, reason: 'origin' };
  if (!this._notificationsAllowed()) return { ok: false, reason: 'disabled' };
  const allow = await this.ensureNotificationPermission(tab, origin);
  if (!allow) return { ok: false, reason: 'denied' };
  if (!this._notificationsAllowed()) return { ok: false, reason: 'disabled' };
  const title = String((payload && payload.title) || '').trim().slice(0, 160);
  const body = String((payload && payload.body) || '').trim().slice(0, 800);
  if (!title) return { ok: false, reason: 'empty' };
  const id = `n-${++this._notifSeq}`;
  if (!this._activeNotifs) this._activeNotifs = new Map();
  let n;
  try {
    n = new Notification({
      title: `${title} — ${getHostname(tab.url)}`,
      body,
      // The in-app interface sound (PGSounds 'notify', gated by module + privacy.notificationSound + Game Mode)
      // is the single notification sound, so the OS notification itself stays silent to avoid a double ring.
      silent: true,
      icon: APP_ICON,
      timeoutType: 'default'
    });
  } catch (err) { return { ok: false, reason: err.message }; }
  const wc = tab.wc;
  const send = (type) => { if (wc && !wc.isDestroyed()) { try { wc.send('pelix:event', { type, id }); } catch (_) {} } };
  const cleanup = () => { if (this._activeNotifs) this._activeNotifs.delete(id); };
  n.on('click', () => {
    try {
      if (this._closed || this.win.isDestroyed()) return;
      if (this.win.isMinimized()) this.win.restore();
      this.win.show(); this.win.focus();
      if (this.tabs.get(tab.id)) this.activateTab(tab.id);
      if (tab.wc && !tab.wc.isDestroyed()) tab.wc.focus();
    } catch (_) {}
    send('page-notify-click');
    cleanup();
  });
  n.on('close', () => { send('page-notify-close'); cleanup(); });
  n.on('failed', (e, err) => { log().warn('notification failed', err); send('page-notify-close'); cleanup(); });
  this._activeNotifs.set(id, n);
  n.show();
  try { this._sendToChrome({ type: 'sound', event: 'notify' }); } catch (_) {}
  return { ok: true, id };
};

proto.closePageNotification = function (id) {
  if (!this._activeNotifs) return;
  const n = this._activeNotifs.get(String(id));
  if (n) { try { n.close(); } catch (_) {} this._activeNotifs.delete(String(id)); }
};

// ── Password manager bridge (page-preload) ─────────────────────
proto.handlePageCredentials = function (tab) {
  const origin = originOf(tab && tab.url);
  const vault = this.ctx.passwords;
  if (!origin) return { status: 'none', items: [] };
  if (!vault.initialized) return { status: 'uninitialized', items: [] };
  if (vault.locked) return { status: 'locked', items: [] };
  const never = this.ctx.settings.get('passwords.neverSave', []) || [];
  if (never.includes(origin)) return { status: 'never', items: [] };
  const items = vault.findForOrigin(origin).map((e) => ({ id: e.id, username: e.username, password: e.password }));
  return { status: 'ok', items };
};

proto.handlePagePasswordSubmit = async function (tab, payload) {
  const origin = originOf(tab && tab.url);
  if (!origin) return { ok: false };
  const username = String((payload && payload.username) || '').trim().slice(0, 200);
  const password = String((payload && payload.password) || '');
  if (!password || !username) return { ok: false };
  const never = this.ctx.settings.get('passwords.neverSave', []) || [];
  if (never.includes(origin)) return { ok: false, reason: 'never' };
  const vault = this.ctx.passwords;
  if (vault.initialized && !vault.locked) {
    const existing = vault.findByOriginAndUsername(origin, username);
    if (existing && existing.password === password) return { ok: true, saved: true, unchanged: true };
  }
  this.showPasswordSave({ origin, username, password });
  return { ok: true, prompted: true };
};

// ── Omnibox ─────────────────────────────────────────────────────
proto.navigateActive = function (url, { newTab = false } = {}) {
  if (!isAllowedUrl(url)) return false;
  if (newTab) { this.tabs.create({ url, workspaceId: this.tabs.activeWorkspaceId, active: true }); return true; }
  const active = this.tabs.active;
  if (active) { active.navigate(url); this.closeTransientOverlay(); return true; }
  this.tabs.create({ url, workspaceId: this.tabs.activeWorkspaceId, active: true });
  return true;
};

proto.commitOmnibox = function (rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) { this.closeOverlay(true); return { ok: false, kind: 'empty' }; }
  const parsed = this.ctx.parseAddress ? this.ctx.parseAddress(input) : require('./url-utils').parseAddressInput(input, this.ctx.searchConfig());
  if (!parsed || !parsed.url) return { ok: false, kind: 'empty' };
  this.closeOverlay(true);
  const tab = this.tabs.active;
  if (tab) {
    if (/^https?:/i.test(parsed.url)) {
      try { this.ctx.history.add({ url: parsed.url, title: parsed.url, favicon: '' }); } catch (_) {}
    }
    tab.navigate(parsed.url);
  } else {
    this.tabs.create({ url: parsed.url, workspaceId: this.tabs.activeWorkspaceId, active: true });
  }
  return { ok: true, kind: parsed.kind, url: parsed.url };
};

proto.pickSuggestion = function (item) {
  if (!item || !item.url) return { ok: false };
  this.closeOverlay(true);
  const tab = this.tabs.active;
  if (tab) tab.navigate(item.url);
  else this.tabs.create({ url: item.url, workspaceId: this.tabs.activeWorkspaceId, active: true });
  return { ok: true };
};

proto.showSuggestions = function (rawInput) {
  const input = String(rawInput === undefined || rawInput === null ? '' : rawInput);
  const ctx = this.ctx;
  const items = buildSuggestions(input, {
    history: ctx.history.recent(400), bookmarks: ctx.bookmarks.items, search: ctx.searchConfig(), limit: 8
  });
  const parsed = require('./url-utils').parseAddressInput(input, ctx.searchConfig());
  this._suggestions = items;
  this._suggestionInput = input;
  if (!items.length) {
    if (this.overlay && this.overlay.kind === 'suggestions') this.closeOverlay(true);
    return { items: [], parsed: parsed.kind || 'empty' };
  }
  const metrics = this.sideMetrics;
  const omni = this._omniboxRect || { x: metrics.sideW + 140, y: 46, width: 520, height: 36 };
  // In the chrome view, rects are relative to the chrome view's own origin (sideW, 0).
  const ax = (metrics.sideW || 0) + Number(omni.x || 0);
  const ay = Number(omni.y || 0) + Number(omni.height || 36) + 6;
  const width = Math.max(360, Math.min(720, Number(omni.width) || 520));
  const data = { items, input, parsed: parsed.kind || 'empty', activeIndex: 0 };
  const existing = this.overlay && this.overlay.kind === 'suggestions';
  if (existing) {
    this.overlay.anchor = { mode: 'popover', x: ax, y: ay, align: 'left', above: false };
    this.overlay.data = data;
    this.overlay.onPick = (item) => this.pickSuggestion(item);
    this.overlay.size.width = width;
    this._applyOverlayBounds();
    this._sendOverlayShow();
    return { items, parsed: parsed.kind || 'empty' };
  }
  if (this.overlay && this.overlay.modal) return { items: [], parsed: 'modal' };
  const id = this.setOverlay('suggestions', {
    anchor: { mode: 'popover', x: ax, y: ay, align: 'left', above: false },
    size: { width, height: 60 }, data, focus: false, focusReturn: 'chrome', persistent: true
  });
  const o = this.overlay;
  if (o && o.id === id) o.onPick = (item) => this.pickSuggestion(item);
  return { items, parsed: parsed.kind || 'empty' };
};

proto.closeSuggestions = function () {
  if (this.overlay && this.overlay.kind === 'suggestions') { this.closeOverlay(true); this.pushState(true); }
};

proto.openSplitterDrag = function () {
  const rect = this._splitterRect;
  if (!rect) return;
  this.setOverlay('splitter', {
    anchor: { mode: 'rect', rect }, size: { width: rect.width + 8, height: rect.height },
    data: {}, focus: true, focusReturn: 'tab'
  });
};

module.exports = {};
