'use strict';
// Overlay-driven UI of a browser window: menus, context menus, panels, dialogs, prompts, password prompts.
const { clipboard, shell, dialog } = require('electron');
const { buildSearchUrl } = require('./url-utils');
const { log } = require('./logger');
const { GROUP_COLORS } = require('./tab-manager');
const themeCodec = require('./theme-codec');

const proto = require('./controller').BrowserWindowController.prototype;

const IT_MENU = 34, IT_SEP = 9, IT_HEADER = 26, MENU_PAD = 12;
function estimateMenuHeight(items) {
  let h = MENU_PAD;
  for (const it of items || []) {
    if (it.separator) h += IT_SEP;
    else if (it.header) h += IT_HEADER;
    else h += IT_MENU;
  }
  return h;
}

// ── Menus ───────────────────────────────────────────────────────
proto._key = function (actionId) {
  try {
    const a = this.app.hotkeys.list().actions.find((x) => x.id === actionId);
    return a && a.accelerator ? a.accelerator : '';
  } catch (_) { return ''; }
};

/** Open a menu anchored at a window point. Returns the overlay id. */
proto.openPointMenu = function ({ items, x, y, width = 280, header = '', onSelect, above = false, focusReturn = 'chrome', modal = false, tag = '' }) {
  const b = this.win.getContentBounds();
  const w = Math.max(200, Math.min(360, width));
  const h = Math.min(estimateMenuHeight(items), Math.max(120, b.height - 24));
  let align = 'left', ax = x, useAbove = above;
  if (ax + w > b.width - 6) { align = 'right'; ax = x + w; }
  if (!useAbove && y + h > b.height - 6) useAbove = true;
  if (useAbove) y = Math.min(b.height - 6, Math.max(y, 60));
  this.setOverlay('menu', {
    anchor: { mode: 'popover', x: ax, y, align, above: useAbove },
    size: { width: w, height: h }, data: { items, header }, focus: true, focusReturn, modal, persistent: true
  });
  if (this.overlay) { this.overlay.onSelect = onSelect || (() => {}); if (tag) this.overlay.tag = tag; }
  return this.overlay ? this.overlay.id : 0;
};

/** “+ Окно” menu: open a private window or jump to any open window of this app. */
proto.openWindowsMenu = function (rect) {
  const t = (k, v) => this.ctx.t(k, v);
  const sx = this.sideMetrics.sideW || 0;
  const ax = sx + (rect ? rect.x + rect.width : this.win.getContentBounds().width - 60);
  const ay = (rect ? rect.y + rect.height : this.chromeHeight) + 6;
  const wm = this.app.windows;
  const list = wm ? [...wm.controllers.values()].filter((c) => !c._closed) : [];
  const items = [
    { id: 'wm:newPrivate', label: t('window.windowPrivateItem'), icon: 'incognito', shortcut: this._key('newPrivate') },
    { separator: true },
    { header: t('window.openWindows') }
  ];
  for (const c of list) {
    const a = c.tabs ? c.tabs.active : null;
    const raw = a ? (a.title || a.url || '') : '';
    const title = raw ? String(raw).replace(/\s+/g, ' ').slice(0, 42) : '';
    const isCur = c.id === this.id;
    const base = c.isPrivate ? t('window.windowPrivateItem') : t('window.windowItem', { n: c.id });
    const label = `${base}${title ? ` — ${title}` : ''}${isCur ? ` · ${t('window.currentWindow')}` : ''}`;
    items.push({ id: `wm:win:${c.id}`, label, icon: c.isPrivate ? 'incognito' : 'window', checked: isCur });
  }
  return this.openPointMenu({
    items, x: ax, y: ay, width: 320, focusReturn: 'chrome', tag: 'windows',
    onSelect: (itemId) => {
      if (itemId === 'wm:newPrivate') { this.runAction('newPrivate'); return; }
      if (itemId.startsWith('wm:win:')) {
        const c = wm && wm.getController(Number(itemId.slice(7)));
        if (c && c.win && !c.win.isDestroyed()) {
          try { if (c.win.isMinimized()) c.win.restore(); c.win.show(); c.win.focus(); } catch (_) {}
        }
      }
    }
  });
};

proto.openMainMenu = function (rect) {
  const t = (k) => this.ctx.t(k);
  const s = this.ctx.settings.data;
  const side = this.sideMetrics;
  const sx = side.sideW || 0;
  const ax = sx + (rect ? rect.x + rect.width : (this.win.getContentBounds().width - sx) - 8);
  const ay = (rect ? rect.y + rect.height : this.chromeHeight) + 6;
  const items = [
    { id: 'newTab', label: t('menu.newTab'), icon: 'plus', shortcut: this._key('newTab') },
    { id: 'newWindow', label: t('menu.newWindow'), icon: 'window', shortcut: this._key('newWindow') },
    { id: 'newPrivate', label: t('menu.newPrivate'), icon: 'incognito', shortcut: this._key('newPrivate') },
    { separator: true },
    { id: 'history', label: t('menu.history'), icon: 'history', shortcut: this._key('history') },
    { id: 'downloads', label: t('menu.downloads'), icon: 'download', shortcut: this._key('downloads') },
    { id: 'bookmarks', label: t('menu.bookmarks'), icon: 'bookmark', shortcut: this._key('bookmarksManager') },
    { id: 'extensions', label: t('menu.extensions'), icon: 'puzzle' },
    { id: 'passwords', label: t('menu.passwords'), icon: 'key' },
    { separator: true },
    { id: 'view', label: t('menu.view'), icon: 'layout', submenu: [
      { id: 'toggleBookmarksBar', label: t('menu.bookmarksBar'), checked: !!s.layout.bookmarksBar },
      { id: 'toggleMusicBar', label: t('menu.musicBar'), checked: !!s.layout.musicBar },
      { id: 'toggleSidebar', label: t('menu.sidebar'), checked: !!s.layout.sidebar.visible, shortcut: this._key('toggleSidebar') },
      { id: 'toggleVerticalTabs', label: t('menu.verticalTabs'), checked: s.layout.tabPosition === 'left' },
      { id: 'splitView', label: t('menu.splitView'), checked: !!this.panes.secondary },
      { id: 'fullscreen', label: t('menu.fullscreen'), checked: this.win.isFullScreen(), shortcut: this._key('fullscreen') }
    ] },
    { id: 'zoom', label: t('menu.zoom'), icon: 'zoom', submenu: [
      { id: 'zoomIn', label: t('menu.zoomIn'), shortcut: this._key('zoomIn') },
      { id: 'zoomOut', label: t('menu.zoomOut'), shortcut: this._key('zoomOut') },
      { id: 'zoomReset', label: t('menu.zoomReset'), shortcut: this._key('zoomReset') }
    ] },
    { id: 'tools', label: t('menu.tools'), icon: 'tools', submenu: [
      { id: 'screenshot', label: t('menu.screenshot'), shortcut: this._key('screenshot') },
      { id: 'pip', label: t('menu.pip'), shortcut: this._key('pip') },
      { id: 'translatePage', label: t('menu.translatePage'), shortcut: this._key('translatePage') },
      { id: 'hotkeys', label: t('menu.hotkeys'), shortcut: this._key('hotkeys') },
      { id: 'clearData', label: t('menu.clearData') }
    ] },
    { separator: true },
    { id: 'easySetup', label: t('menu.easySetup'), icon: 'palette' },
    { id: 'settings', label: t('menu.settings'), icon: 'settings', shortcut: this._key('settings') },
    { id: 'about', label: t('menu.about'), icon: 'info' },
    { separator: true },
    { id: 'exit', label: t('menu.exit'), icon: 'power', danger: true }
  ];
  const map = {
    newTab: 'newTab', newWindow: 'newWindow', newPrivate: 'newPrivate', history: 'history', downloads: 'downloads',
    bookmarks: 'bookmarksManager', extensions: 'extensions', passwords: 'passwords', hotkeys: 'hotkeys',
    clearData: 'settings:privacy', settings: 'settings', about: 'settings:about', exit: 'exit', screenshot: 'screenshot',
    pip: 'pip', translatePage: 'translatePage', splitView: 'splitView', fullscreen: 'fullscreen', zoomIn: 'zoomIn', zoomOut: 'zoomOut', zoomReset: 'zoomReset',
    toggleBookmarksBar: 'bookmarksBar', toggleMusicBar: 'musicBar', toggleSidebar: 'toggleSidebar', easySetup: 'easySetup'
  };
  return this.openPointMenu({
    items, x: ax, y: ay, width: 304, onSelect: (itemId) => {
      if (itemId === 'toggleVerticalTabs') {
        const cur = this.ctx.settings.get('layout.tabPosition', 'top');
        this.ctx.settings.set('layout.tabPosition', cur === 'left' ? 'top' : 'left', { immediate: true });
        return;
      }
      if (map[itemId]) this.runAction(map[itemId]);
    }
  });
};

proto.openDownloadsPanel = function (rect) {
  const sx = this.sideMetrics.sideW || 0;
  const ax = sx + (rect ? rect.x + rect.width : this.win.getContentBounds().width - 60);
  const ay = (rect ? rect.y + rect.height : this.chromeHeight) + 6;
  this.setOverlay('downloads', {
    anchor: { mode: 'popover', x: ax, y: ay, align: 'right' }, size: { width: 430, height: 540 },
    focus: true, focusReturn: 'chrome', persistent: true
  });
};

proto.openExtensionsPanel = function (rect) {
  const sx = this.sideMetrics.sideW || 0;
  const ax = sx + (rect ? rect.x + rect.width : this.win.getContentBounds().width - 100);
  const ay = (rect ? rect.y + rect.height : this.chromeHeight) + 6;
  this.setOverlay('extensions', {
    anchor: { mode: 'popover', x: ax, y: ay, align: 'right' }, size: { width: 430, height: 540 },
    focus: true, focusReturn: 'chrome', persistent: true
  });
};

// “Easy Setup”: a compact Opera GX-style quick-customization panel (presets, accent, density, wallpaper, panels).
proto.openSetupPanel = function (rect) {
  const sx = this.sideMetrics.sideW || 0;
  const ax = sx + (rect ? rect.x + rect.width : this.win.getContentBounds().width - 10);
  const ay = (rect ? rect.y + rect.height : this.chromeHeight) + 6;
  this.setOverlay('setup', {
    anchor: { mode: 'popover', x: ax, y: ay, align: 'right' }, size: { width: 392, height: 720 },
    focus: true, focusReturn: 'chrome', persistent: true, tag: 'setup'
  });
};

/** Apply an appearance-only patch coming from the Easy Setup overlay. Returns the accepted subset. */
proto.applyAppearancePatch = function (patch) {
  const clean = themeCodec.sanitizePatch(patch);
  const n = themeCodec.applyPatch(this.ctx.settings, clean);
  if (n) this.app.windows.broadcastState();
  return { ok: true, applied: n };
};

proto.showTabContextMenu = function (tab, wx, wy) {
  if (!tab) return;
  const t = (k, v) => this.ctx.t(k, v);
  const ws = this.tabs.workspaces;
  const groups = this.tabs.groupsForWorkspace(tab.workspaceId);
  const groupItems = groups.map((g) => ({ id: `group:${g.id}`, label: g.name, checked: tab.groupId === g.id, color: g.color }));
  if (tab.groupId) groupItems.unshift({ id: 'group:none', label: t('tabs.noGroup'), checked: false });
  groupItems.push({ separator: true }, { id: 'group:new', label: t('tabs.newGroup') });
  const wsItems = ws.list.map((w) => ({ id: `ws:${w.id}`, label: w.name, checked: w.id === tab.workspaceId, color: w.color }));
  wsItems.push({ separator: true }, { id: 'ws:new', label: t('workspaces.new') });
  const items = [
    { id: 'ctx:newTab', label: t('tabs.newTab'), icon: 'plus' },
    { id: 'ctx:reload', label: t('tabs.reload'), icon: 'reload' },
    { id: 'ctx:duplicate', label: t('tabs.duplicate'), icon: 'copy', shortcut: this._key('duplicateTab') },
    { separator: true },
    { id: 'ctx:pin', label: tab.pinned ? t('tabs.unpin') : t('tabs.pin'), icon: 'pin' },
    { id: 'ctx:mute', label: tab.muted ? t('tabs.unmute') : t('tabs.mute'), icon: tab.muted ? 'volumeOff' : 'volume', shortcut: this._key('muteTab') },
    tab.asleep
      ? { id: 'ctx:wake', label: t('tabs.wake'), icon: 'sun' }
      : { id: 'ctx:sleep', label: t('tabs.sleep'), icon: 'moon', disabled: this.paneTabIds().includes(tab.id) },
    { separator: true },
    { id: 'group', label: t('tabs.group'), icon: 'folder', submenu: groupItems },
    { id: 'workspace', label: t('tabs.moveToWorkspace'), icon: 'layers', submenu: wsItems },
    { separator: true },
    { id: 'ctx:close', label: t('tabs.close'), icon: 'x', shortcut: this._key('closeTab') },
    { id: 'ctx:closeOthers', label: t('tabs.closeOthers') },
    { id: 'ctx:closeRight', label: t('tabs.closeToRight') }
  ];
  this.openPointMenu({
    items, x: wx, y: wy, width: 290, focusReturn: 'tab', header: (tab.title || tab.displayUrl || '').slice(0, 80),
    onSelect: (itemId) => this._onTabMenuSelect(tab, itemId)
  });
};

proto._onTabMenuSelect = async function (tab, itemId) {
  const t = this.tabs;
  if (itemId === 'ctx:newTab') { t.create({ url: this.ctx.settings.get('startup.homepage', 'pelix://newtab/') || 'pelix://newtab/', workspaceId: tab.workspaceId, active: true }); return; }
  if (itemId === 'ctx:reload') { tab.reload(); return; }
  if (itemId === 'ctx:duplicate') { t.duplicate(tab.id); return; }
  if (itemId === 'ctx:pin') { t.pin(tab.id); return; }
  if (itemId === 'ctx:mute') { t.mute(tab.id); return; }
  if (itemId === 'ctx:sleep') { await t.sleep(tab.id, { reason: 'manual', force: true }); return; }
  if (itemId === 'ctx:wake') { t.wake(tab.id); return; }
  if (itemId.startsWith('group:')) {
    const gid = itemId.slice(6);
    if (gid === 'none') { t.assignTab(tab.id, ''); return; }
    if (gid === 'new') {
      const name = await this.prompt({ title: this.ctx.t('tabs.newGroup'), label: this.ctx.t('tabs.groupNameLabel'), placeholder: this.ctx.t('tabs.groupNamePlaceholder'), maxLength: 40 });
      if (name) t.createGroup({ name, tabId: tab.id, workspaceId: tab.workspaceId, color: GROUP_COLORS[t.groups.length % GROUP_COLORS.length] });
      return;
    }
    t.assignTab(tab.id, gid);
    return;
  }
  if (itemId.startsWith('ws:')) {
    const wid = itemId.slice(3);
    if (wid === 'new') {
      const name = await this.prompt({ title: this.ctx.t('workspaces.new'), label: this.ctx.t('workspaces.nameLabel'), placeholder: this.ctx.t('workspaces.namePlaceholder'), maxLength: 40 });
      if (name) { const w = t.createWorkspace(name); tab.workspaceId = w.id; tab.groupId = ''; this.scheduleSessionSave(); this.tabsChanged(); }
      return;
    }
    if (t.get(wid) || t.workspaces.list.some((w) => w.id === wid)) {
      if (wid !== tab.workspaceId) { tab.workspaceId = wid; tab.groupId = ''; this.scheduleSessionSave(); this.tabsChanged(); }
    }
    return;
  }
  if (itemId === 'ctx:close') { t.close(tab.id); return; }
  if (itemId === 'ctx:closeOthers') { t.setActive(tab.id, { silent: true }); t.closeOthers(tab.id); return; }
  if (itemId === 'ctx:closeRight') { t.closeToRight(tab.id); return; }
};

proto.showPageContextMenu = function (tab, params) {
  if (!tab) return;
  const t = (k, v) => this.ctx.t(k, v);
  const rect = this._paneRects.get(tab.id) || this._contentArea;
  const wx = rect.x + (params.x || 0);
  const wy = rect.y + (params.y || 0);
  const items = [];
  const url = params.linkURL || '';
  const sel = (params.selectionText || '').trim();
  const flags = params.editFlags || {};
  const add = (it) => items.push(it);
  const sep = () => { if (items.length && !items[items.length - 1].separator) items.push({ separator: true }); };

  if (/^https?:/i.test(url)) {
    add({ id: 'link:newtab', label: t('context.openLinkNewTab'), icon: 'external' });
    add({ id: 'link:copy', label: t('context.copyLink'), icon: 'link' });
    sep();
  }
  if (sel) {
    add({ id: 'sel:copy', label: t('context.copy'), icon: 'copy', shortcut: 'Ctrl+C' });
    if (this.ctx.settings.get('modules.translator', true)) add({ id: 'sel:translate', label: t('context.translateSelection'), icon: 'translate' });
    const search = this.ctx.searchConfig();
    const engineId = search.engine || 'google';
    add({ id: 'sel:search', label: t('context.searchFor', { query: sel.length > 26 ? `${sel.slice(0, 26)}…` : sel }), icon: 'search' });
    sep();
  }
  if (params.isEditable) {
    add({ id: 'edit:undo', label: t('context.undo'), disabled: flags.canUndo === false });
    add({ id: 'edit:redo', label: t('context.redo'), disabled: flags.canRedo === false });
    sep();
    add({ id: 'edit:cut', label: t('context.cut'), disabled: flags.canCut === false });
    add({ id: 'edit:copy', label: t('context.copy'), disabled: flags.canCopy === false && !sel });
    add({ id: 'edit:paste', label: t('context.paste'), disabled: flags.canPaste === false });
    add({ id: 'edit:selectAll', label: t('context.selectAll'), disabled: flags.canSelectAll === false });
    sep();
  }
  if (params.mediaType === 'image' && /^(https?:|data:image)/i.test(params.srcURL || '')) {
    add({ id: 'img:newtab', label: t('context.openImageNewTab'), icon: 'image' });
    add({ id: 'img:copy', label: t('context.copyImage'), disabled: !params.hasImageContents });
    add({ id: 'img:save', label: t('context.saveImage'), icon: 'download' });
    if (/^https?:/i.test(params.srcURL)) add({ id: 'img:copyUrl', label: t('context.copyImageAddress'), icon: 'link' });
    sep();
  }
  if ((params.mediaType === 'audio' || params.mediaType === 'video') && /^https?:/i.test(params.srcURL || '')) {
    add({ id: 'media:copy', label: t('context.copyMediaAddress'), icon: 'link' });
    add({ id: 'media:download', label: t('context.saveMedia'), icon: 'download' });
    sep();
  }
  if (!params.isEditable) {
    add({ id: 'nav:back', label: t('toolbar.back'), icon: 'back', disabled: !tab.canGoBack });
    add({ id: 'nav:forward', label: t('toolbar.forward'), icon: 'forward', disabled: !tab.canGoForward });
    add({ id: 'nav:reload', label: t('tabs.reload'), icon: 'reload' });
    sep();
    if (this.ctx.settings.get('modules.translator', true) && /^https?:/i.test(tab.url)) {
      add({ id: 'page:translate', label: t('context.translatePage'), icon: 'translate' });
      add({ id: 'page:restore', label: t('context.restorePage'), icon: 'restore' });
    }
    add({ id: 'page:screenshot', label: t('menu.screenshot'), icon: 'camera' });
    if (params.mediaType === 'video') add({ id: 'page:pip', label: t('menu.pip'), icon: 'pip' });
    sep();
    add({ id: 'page:copyUrl', label: t('context.copyPageAddress'), icon: 'link' });
  }
  const isNewtabPage = /^pelix:\/\/newtab\/?([?#]|$)/.test(tab.url || '');
  if (isNewtabPage && !params.isEditable) {
    add({ id: 'nt:edit', label: t('newtab.edit'), icon: 'layout' });
    sep();
  }
  while (items.length && items[items.length - 1].separator) items.pop();
  if (!items.length) return;
  this.openPointMenu({
    items, x: wx, y: wy, width: 290, focusReturn: 'tab',
    onSelect: (itemId) => this._onPageMenuSelect(tab, params, itemId)
  });
};

proto._onPageMenuSelect = async function (tab, params, itemId) {
  const t = (k, v) => this.ctx.t(k, v);
  const wc = tab.wc;
  const sel = (params.selectionText || '').trim();
  try {
    switch (itemId) {
      case 'link:newtab': this.tabs.create({ url: params.linkURL, workspaceId: tab.workspaceId, background: true }); return;
      case 'link:copy': clipboard.writeText(params.linkURL); this.setToast(t('toast.copied')); return;
      case 'sel:copy': clipboard.writeText(sel); this.setToast(t('toast.copied')); return;
      case 'sel:translate': await this.translateSelection(tab, sel, params); return;
      case 'sel:search': {
        const search = this.ctx.searchConfig();
        const url = buildSearchUrl(sel, search.engine || 'google', search);
        this.tabs.create({ url, workspaceId: tab.workspaceId }); return;
      }
      case 'edit:undo': if (wc) wc.undo(); return;
      case 'edit:redo': if (wc) wc.redo(); return;
      case 'edit:cut': if (wc) wc.cut(); return;
      case 'edit:copy': if (wc) wc.copy(); return;
      case 'edit:paste': if (wc) wc.paste(); return;
      case 'edit:selectAll': if (wc) wc.selectAll(); return;
      case 'img:newtab': this.tabs.create({ url: params.srcURL, workspaceId: tab.workspaceId, background: true }); return;
      case 'img:copy': if (wc) wc.copyImageAt(params.x, params.y); this.setToast(t('toast.copied')); return;
      case 'img:save': if (wc) wc.downloadURL(params.srcURL); this.setToast(t('toast.downloadStarted')); return;
      case 'img:copyUrl': clipboard.writeText(params.srcURL); this.setToast(t('toast.copied')); return;
      case 'media:copy': clipboard.writeText(params.srcURL); this.setToast(t('toast.copied')); return;
      case 'media:download': if (wc) wc.downloadURL(params.srcURL); this.setToast(t('toast.downloadStarted')); return;
      case 'nav:back': tab.goBack(); return;
      case 'nav:forward': tab.goForward(); return;
      case 'nav:reload': tab.reload(); return;
      case 'page:translate': await this.translatePage(tab); return;
      case 'page:restore': await this.restoreTranslation(tab); return;
      case 'page:screenshot': await this.captureScreenshot(); return;
      case 'page:pip': { const r = await tab.setPictureInPicture(); if (!r.ok) this.setToast(t(`pip.${r.result || 'error'}`), r.result === 'entered' || r.result === 'exited' ? 'info' : 'error'); return; }
      case 'page:copyUrl': clipboard.writeText(tab.url); this.setToast(t('toast.copied')); return;
      case 'nt:edit': if (wc && !wc.isDestroyed()) { try { wc.send('pelix:event', { type: 'newtab-edit', on: true }); } catch (_) {} } return;
      default: return;
    }
  } catch (err) { this.setToast(err.message || String(err), 'error'); }
};

// ── Dialogs & prompts (Promise-based overlays) ───────────────────
proto.confirm = function ({ title, message, confirmLabel, cancelLabel, danger = false }) {
  return new Promise((resolve) => {
    this.closeTransientOverlay();
    const id = this.setOverlay('confirm', {
      anchor: { mode: 'center' }, size: { width: 470, height: 220 },
      data: { title: title || '', message: message || '', confirmLabel: confirmLabel || this.ctx.t('dialog.confirm'), cancelLabel: cancelLabel || this.ctx.t('dialog.cancel'), danger: !!danger },
      modal: true, focus: true, focusReturn: 'chrome'
    });
    this._overlayResolvers.set(id, (v) => resolve(v === true));
  });
};

proto.prompt = function ({ title, label, value = '', placeholder = '', confirmLabel, cancelLabel, maxLength = 120, multiline = false }) {
  return new Promise((resolve) => {
    this.closeTransientOverlay();
    const id = this.setOverlay('prompt', {
      anchor: { mode: 'center' }, size: { width: 470, height: 236 },
      data: { title: title || '', label: label || '', value: value || '', placeholder: placeholder || '', confirmLabel: confirmLabel || this.ctx.t('dialog.ok'), cancelLabel: cancelLabel || this.ctx.t('dialog.cancel'), maxLength, multiline },
      modal: true, focus: true, focusReturn: 'chrome'
    });
    this._overlayResolvers.set(id, (v) => resolve(v === null || v === undefined ? null : String(v)));
  });
};

// ── Site permissions ────────────────────────────────────────────
proto.showPermissionDialog = function (p) {
  if (this.overlay && this.overlay.kind === 'permission') { this._pendingPermissions.push(p); return; }
  if (this.overlay && this.overlay.modal) { this._pendingPermissions.push(p); return; }
  if (this.overlay) this.closeOverlay(true);
  this._showPermissionNow(p);
};

proto._showPermissionNow = function (p) {
  this._pendingPermission = p;
  let host = p.origin;
  try { host = new URL(p.origin).hostname; } catch (_) {}
  this.setOverlay('permission', {
    anchor: { mode: 'center' }, size: { width: 480, height: 248 },
    data: { origin: p.origin, host, key: p.key, mediaTypes: p.mediaTypes || [] },
    modal: true, focus: true, focusReturn: 'tab'
  });
};

proto._showNextPendingPermission = function () {
  if (this._closed) return;
  if (this.overlay && this.overlay.modal) return;
  const p = this._pendingPermissions.shift();
  if (p) this._showPermissionNow(p);
};

// ── Password save prompt ────────────────────────────────────────
proto.showPasswordSave = function ({ origin, username, password }) {
  const vault = this.ctx.passwords;
  const mode = !vault.initialized ? 'setup' : (vault.locked ? 'unlock' : 'save');
  let host = origin;
  try { host = new URL(origin).hostname; } catch (_) {}
  if (this.overlay) this.closeOverlay(true);
  this.setOverlay('password-save', {
    anchor: { mode: 'center' }, size: { width: 480, height: mode === 'save' ? 300 : 360 },
    data: { origin, host, username, password, mode, error: '' },
    modal: true, focus: true, focusReturn: 'tab'
  });
};

proto._handlePasswordResponse = function (cmd) {
  const vault = this.ctx.passwords;
  const data = (this.overlay && this.overlay.data) || {};
  const action = cmd.action;
  const t = (k, v) => this.ctx.t(k, v);
  const closeWithFocus = () => { this.closeOverlay(); };
  if (action === 'dismiss' || action === 'close') { closeWithFocus(); return; }
  if (action === 'never') {
    const never = (this.ctx.settings.get('passwords.neverSave', []) || []).slice();
    if (!never.includes(data.origin)) never.push(data.origin);
    this.ctx.settings.set('passwords.neverSave', never, { immediate: true });
    closeWithFocus();
    return;
  }
  if (action !== 'save') return;
  const master = String(cmd.master || '');
  try {
    if (data.mode === 'setup') {
      if (master.length < 8) { this.updateOverlay({ error: t('password.errorShort') }); return; }
      if (master !== String(cmd.confirmMaster || '')) { this.updateOverlay({ error: t('password.errorMismatch') }); return; }
      vault.setup(master);
    } else if (data.mode === 'unlock') {
      if (!master) { this.updateOverlay({ error: t('password.errorEmpty') }); return; }
      try { vault.unlock(master); } catch (_) { this.updateOverlay({ error: t('password.errorWrong') }); return; }
    }
    vault.add({ origin: data.origin, username: data.username, password: data.password, name: data.host });
    closeWithFocus();
    this.setToast(t('password.savedToast', { host: data.host }));
  } catch (err) {
    this.updateOverlay({ error: String(err && err.message ? err.message : err) });
  }
};

// ── Translate selection popup ───────────────────────────────────
proto.translateSelection = async function (tab, text, params) {
  const rect = this._paneRects.get(tab.id) || this._contentArea;
  const selRect = params.selectionRect || null;
  let x = rect.x + (selRect ? selRect.x + Math.min(selRect.width, 340) : (params.x || 40));
  let y = rect.y + (selRect ? selRect.y + selRect.height + 6 : (params.y || 40) + 8);
  if (selRect && y + 210 > rect.y + rect.height) y = Math.max(rect.y + 6, rect.y + selRect.y - 216);
  const target = this.ctx.language === 'en' ? 'en' : 'ru';
  let anchor = { mode: 'popover', x, y, align: 'left', above: false };
  // Keep the popup inside the pane horizontally.
  const b = this.win.getContentBounds();
  if (x + 390 > b.width - 6) anchor = { mode: 'popover', x: x + 380, y, align: 'right', above: false };
  this.setOverlay('translate', {
    anchor, size: { width: 390, height: 200 },
    data: { loading: true, text, translation: '', error: '', source: text.slice(0, 80), target, fromSelection: true },
    focus: true, focusReturn: 'tab', persistent: true
  });
  try {
    const translation = await this.ctx.translator.translateText(text, target);
    if (this.overlay && this.overlay.kind === 'translate') this.updateOverlay({ loading: false, translation });
  } catch (err) {
    if (this.overlay && this.overlay.kind === 'translate') this.updateOverlay({ loading: false, error: err.message || String(err) });
  }
};

// ── Overlay command dispatch ────────────────────────────────────
proto.handleOverlayCommand = async function (cmd) {
  if (!cmd || typeof cmd !== 'object' || this._closed) return;
  if (cmd.cmd === 'resize') { this.onOverlayResize(cmd.width, cmd.height); return; }
  const o = this.overlay;
  if (!o) return;
  try {
    switch (cmd.cmd) {
      case 'close': this._dismissOverlayByUser(); return;
      case 'menu:select': {
        const select = o.onSelect;
        if (!select) { this.closeOverlay(); return; }
        let res;
        try { res = select(String(cmd.itemId || '')); }
        catch (err) { log().warn('menu action failed', err.message); this.setToast(this.ctx.t('toast.actionFailed'), 'error'); res = undefined; }
        if (this.overlay === o && res !== 'keep') this.closeOverlay();
        return;
      }
      case 'confirm': this._resolveOverlay(!!cmd.value); this.closeOverlay(); return;
      case 'prompt': this._resolveOverlay(cmd.value === null || cmd.value === undefined ? null : String(cmd.value)); this.closeOverlay(); return;
      case 'perm:respond': {
        const p = this._pendingPermission;
        this._pendingPermission = null;
        this.closeOverlay();
        if (p) p.onDecide(!!cmd.allow, cmd.remember !== false);
        return;
      }
      case 'pw:respond': this._handlePasswordResponse(cmd); return;
      case 'download:cmd': this._runDownloadCommand(cmd); return;
      case 'ext:cmd': await this._runExtensionCommand(cmd); return;
      case 'translate:cmd': {
        if (cmd.action === 'copy' && o.data.translation) { clipboard.writeText(o.data.translation); this.setToast(this.ctx.t('toast.copied')); }
        else if (cmd.action === 'close') this.closeOverlay();
        return;
      }
      case 'suggest:pick': {
        const items = (o.data && o.data.items) || [];
        const item = items[Number(cmd.index) || 0];
        this.closeOverlay(true);
        if (item && o.onPick) o.onPick(item);
        this.pushState(true);
        return;
      }
      case 'split:move': {
        const area = this._contentArea;
        const r = o.rect || { x: 0 };
        const screenX = r.x + Number(cmd.clientX || 0);
        this.setSplitRatio((screenX - area.x) / Math.max(1, area.width));
        return;
      }
      case 'split:end': this.closeOverlay(true); this.pushState(true); return;
      case 'setup:apply': {
        // Accepted keys are validated by theme-codec; broadcastState() refreshes chrome, side, overlay and pages.
        this.applyAppearancePatch(cmd.patch);
        return;
      }
      case 'setup:openSettings':
        this.closeOverlay(true);
        this.openInternal('settings', { hash: 'appearance' });
        return;
      default: return;
    }
  } catch (err) {
    log().warn('overlay command failed', cmd.cmd, err.message);
  }
};

proto._dismissOverlayByUser = function () {
  const o = this.overlay;
  if (!o) return;
  if (o.kind === 'permission') {
    const p = this._pendingPermission;
    this._pendingPermission = null;
    this.closeOverlay();
    if (p) p.onDecide(false, false);
    return;
  }
  this.closeOverlay();
};

// ── Panel list commands ─────────────────────────────────────────
proto._runDownloadCommand = function (cmd) {
  const dl = this.ctx.downloads;
  const t = (k, v) => this.ctx.t(k, v);
  const id = cmd.id;
  switch (cmd.action) {
    case 'pause': dl.pause(id); break;
    case 'resume': dl.resume(id); break;
    case 'cancel': dl.cancel(id); break;
    case 'retry': { const r = dl.retry(id); if (!r.ok) this.setToast(r.error, 'error'); break; }
    case 'remove': dl.remove(id); break;
    case 'clearFinished': dl.clearFinished(); break;
    case 'openFolder': dl.openFolder(id); break;
    case 'openFile': dl.openFile(id).then((r) => { if (!r.ok) this.setToast(r.error, 'error'); }).catch(() => {}); break;
    case 'scan': dl.scanFile(id).then((r) => {
      if (r.status === 'clean') this.setToast(t('downloads.scanClean'));
      else if (r.status === 'threat') this.setToast(t('downloads.scanThreat'), 'error');
      else this.setToast(r.error || t('downloads.scanUnavailable'), 'error');
    }).catch(() => {}); break;
    case 'openDir': shell.openPath(dl.downloadDir).catch(() => {}); break;
    default: break;
  }
  if (this.overlay && this.overlay.kind === 'downloads') this._sendOverlayData();
  this.pushState();
};

proto._runExtensionCommand = async function (cmd) {
  const ext = this.ctx.extensions;
  const t = (k, v) => this.ctx.t(k, v);
  const id = cmd.id;
  const keepPanel = async () => { if (this.overlay && this.overlay.kind === 'extensions') this._sendOverlayData(); this.pushState(); };
  try {
    switch (cmd.action) {
      case 'installFolder': {
        const r = await dialog.showOpenDialog(this.win, { title: t('extensions.installFolder'), properties: ['openDirectory'] });
        if (r.canceled || !r.filePaths[0]) return;
        this.setToast(t('extensions.installing'));
        const res = await ext.installFromFolder(r.filePaths[0]);
        this.setToast(res.record.loaded ? t('extensions.installedToast', { name: res.record.name }) : t('extensions.installedNotLoadedToast', { name: res.record.name }), res.record.loaded ? 'info' : 'error');
        break;
      }
      case 'installCrx': {
        const r = await dialog.showOpenDialog(this.win, { title: t('extensions.installFile'), properties: ['openFile'], filters: [{ name: 'CRX / ZIP', extensions: ['crx', 'zip'] }] });
        if (r.canceled || !r.filePaths[0]) return;
        this.setToast(t('extensions.installing'));
        const res = await ext.installFromCrxFile(r.filePaths[0]);
        this.setToast(res.record.loaded ? t('extensions.installedToast', { name: res.record.name }) : t('extensions.installedNotLoadedToast', { name: res.record.name }), res.record.loaded ? 'info' : 'error');
        break;
      }
      case 'installStore': {
        // No ID typing: a Chrome Web Store item page already carries the 32-letter id in its address.
        // The active tab wins; otherwise any open tab counts, so the button also works from Settings.
        const re = /(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore)\/detail\/(?:[^/?#]+\/)?([a-p]{32})/i;
        const urls = [this.tabs.active ? String(this.tabs.active.url || '') : '']
          .concat((Array.isArray(this.tabs.tabs) ? this.tabs.tabs : []).map((x) => String(x.url || '')));
        const m = urls.map((u) => u.match(re)).find(Boolean);
        if (m) {
          this.setToast(t('extensions.installing'));
          const res = await ext.installFromCws(m[1]);
          this.setToast(res.record.loaded ? t('extensions.installedToast', { name: res.record.name }) : t('extensions.installedNotLoadedToast', { name: res.record.name }), res.record.loaded ? 'info' : 'error');
        } else {
          this.openUrl('https://chromewebstore.google.com/', { newTab: true });
          this.setToast(t('extensions.storeOpenedHint'));
        }
        break;
      }
      case 'installCws': {
        const cwsId = await this.prompt({ title: t('extensions.installCwsTitle'), label: t('extensions.cwsIdLabel'), placeholder: t('extensions.cwsIdPlaceholder'), maxLength: 40 });
        if (!cwsId) return;
        this.setToast(t('extensions.installing'));
        const res = await ext.installFromCws(cwsId);
        this.setToast(res.record.loaded ? t('extensions.installedToast', { name: res.record.name }) : t('extensions.installedNotLoadedToast', { name: res.record.name }), res.record.loaded ? 'info' : 'error');
        break;
      }
      case 'enable': { const r = await ext.enable(id); if (!r.loaded && r.error) this.setToast(`${t('extensions.loadFailed')}: ${r.error}`, 'error'); break; }
      case 'disable': await ext.disable(id); break;
      case 'reload': { const r = await ext.reload(id); if (r.ok && !r.loaded) this.setToast(`${t('extensions.loadFailed')}${r.error ? `: ${r.error}` : ''}`, 'error'); break; }
      case 'remove': {
        const rec = ext.installed.find((x) => x.id === id);
        if (!rec) break;
        const ok = await this.confirm({ title: t('extensions.removeTitle'), message: t('extensions.removeConfirm', { name: rec.name }), confirmLabel: t('extensions.remove'), danger: true });
        if (!ok) { if (!cmd.fromMenu) this.openExtensionsPanelFromLast(); return; }
        await ext.remove(id);
        this.setToast(t('extensions.removedToast', { name: rec.name }));
        break;
      }
      case 'update': {
        const r = await ext.update(id);
        this.setToast(r.updated ? t('extensions.updatedToast', { version: r.version }) : t('extensions.upToDateToast'), r.ok ? 'info' : 'error');
        break;
      }
      case 'updateAll': {
        let updated = 0, failed = 0;
        for (const rec of ext.installed.filter((x) => x.source === 'cws')) {
          try { const r = await ext.update(rec.id); if (r.updated) updated++; } catch (_) { failed++; }
        }
        this.setToast(t('extensions.updateAllDone', { updated, failed }), failed ? 'error' : 'info');
        break;
      }
      case 'setPrivate': ext.setPrivateAllowed(id, !!cmd.value); break;
      case 'openOptions': {
        const url = ext.openOptionsUrl(id);
        if (url) this.tabs.create({ url, active: true });
        else this.setToast(t('extensions.noOptionsPage'), 'error');
        break;
      }
      default: break;
    }
  } catch (err) {
    this.setToast(String(err && err.message ? err.message : err), 'error');
  }
  await keepPanel();
};

/** Context menu of an extension action button on the toolbar. */
proto.openExtensionMenu = function (id, wx, wy) {
  const ext = this.ctx.extensions;
  const rec = ext.installed.find((r) => r.id === id);
  if (!rec) return;
  const t = (k, v) => this.ctx.t(k, v);
  const info = this._extensionActionInfo(id);
  const items = [];
  if (rec.enabled && info) {
    if (rec.optionsPage) items.push({ id: 'ext:options', label: t('extensions.options'), icon: 'settings' });
    items.push({ id: 'ext:reload', label: t('extensions.menu.reload'), icon: 'refresh' });
    items.push({ separator: true });
  }
  items.push({ id: 'ext:toggle', label: rec.enabled ? t('extensions.disable') : t('extensions.enable'), icon: 'power' });
  items.push({ separator: true });
  items.push({ id: 'ext:remove', label: t('extensions.remove'), icon: 'trash', danger: true });
  items.push({ id: 'ext:manage', label: t('extensions.menu.manage'), icon: 'puzzle' });
  if (this._extPopup) this.closeExtensionPopup();
  this.openPointMenu({
    items, x: wx, y: wy, width: 260, focusReturn: 'chrome', tag: 'extension', header: rec.name || '',
    onSelect: (itemId) => {
      if (itemId === 'ext:options') {
        const url = ext.openOptionsUrl(id);
        if (url) this.tabs.create({ url, active: true }); else this.setToast(t('extensions.noOptionsPage'), 'error');
      } else if (itemId === 'ext:reload') this._runExtensionCommand({ action: 'reload', id });
      else if (itemId === 'ext:toggle') this._runExtensionCommand({ action: rec.enabled ? 'disable' : 'enable', id });
      else if (itemId === 'ext:remove') this._runExtensionCommand({ action: 'remove', id, fromMenu: true });
      else if (itemId === 'ext:manage') this.openExtensionsPanelFromLast();
    }
  });
};

proto.openExtensionsPanelFromLast = function () {
  const b = this.win.getContentBounds();
  const sx = this.sideMetrics.sideW || 0;
  this.setOverlay('extensions', { anchor: { mode: 'popover', x: b.width - 20, y: this.chromeHeight + 6, align: 'right' }, size: { width: 430, height: 540 }, focus: true, focusReturn: 'chrome', persistent: true });
};

module.exports = {};
