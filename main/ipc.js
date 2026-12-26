'use strict';
// IPC router. Every renderer call goes through one validated channel: pelix:call.
const { ipcMain, shell, clipboard } = require('electron');
const { displayUrl, getHostname } = require('./url-utils');
const { handleInternal, handlePage, mergedDict } = require('./ipc-internal');
const { GROUP_COLORS } = require('./tab-manager');
const { uid } = require('./profile');
const { saveLayout, resetLayout } = require('./toolbar-layout');
const { log } = require('./logger');

let registered = false;

function windowPoint(ctrl, role, x, y) {
  const m = ctrl.sideMetrics || {};
  if (role === 'chrome') return { x: (m.sideW || 0) + Number(x || 0), y: Number(y || 0) };
  return { x: Number(x || 0), y: Number(y || 0) + (m.vertical ? 0 : (m.topH || 0)) };
}

function rectToWindow(ctrl, role, rect) {
  if (!rect) return null;
  const p = windowPoint(ctrl, role, rect.x, rect.y);
  return { ...p, width: rect.width, height: rect.height };
}

async function handleUi(appCtx, ctrl, role, method, payload) {
  const ctx = ctrl.ctx;
  const s = ctx.settings;
  const t = (k, v) => ctx.t(k, v);
  const wm = appCtx.windows;
  switch (method) {
    case 'state.get': return { ok: true, state: ctrl.buildChromeState(), role };
    case 'i18n.dict': return { ok: true, lang: payload.lang || ctx.language, dict: mergedDict(payload.lang || ctx.language) };
    case 'ui.ready': ctrl.pushState(true); return { ok: true };

    case 'action':
      await ctrl.runAction(payload.id, { tab: ctrl.tabs.active, arg: payload.arg });
      return { ok: true };

    case 'window': {
      const win = ctrl.win;
      switch (payload.cmd) {
        case 'minimize': win.minimize(); break;
        case 'maximize': if (win.isMaximized()) win.unmaximize(); else win.maximize(); break;
        case 'close': win.close(); break;
        case 'newWindow': await ctrl.runAction('newWindow'); break;
        case 'newPrivate': await ctrl.runAction('newPrivate'); break;
        case 'fullscreen': await ctrl.runAction('fullscreen'); break;
        default: break;
      }
      return { ok: true };
    }

    case 'ui.chromeHeight': ctrl.setChromeHeight(payload.height); return { ok: true };
    case 'ui.omniboxRect': ctrl.setOmniboxRect(payload.rect); return { ok: true };
    case 'ui.dismissTransient': ctrl.closeTransientOverlay(); return { ok: true };
    case 'ui.openDir': {
      const map = { downloads: ctx.downloads.downloadDir, screenshots: ctx.screenshot.directory, logs: require('path').join(appCtx.userDataDir, 'logs') };
      const dir = map[payload.target];
      if (dir) shell.openPath(dir).catch(() => {});
      return { ok: true };
    }
    case 'toast.open': {
      const file = String(payload.path || '');
      if (file) { try { shell.showItemInFolder(file); } catch (_) {} }
      return { ok: true };
    }

    // ── Omnibox ─────────────────────────────────────────────────
    case 'omnibox.input': return { ok: true, ...ctrl.showSuggestions(payload.input) };
    case 'omnibox.commit': return { ok: true, ...ctrl.commitOmnibox(payload.input) };
    case 'omnibox.close': ctrl.closeSuggestions(); return { ok: true };
    case 'omnibox.highlight':
      if (ctrl.overlay && ctrl.overlay.kind === 'suggestions') ctrl.updateOverlay({ activeIndex: Math.max(0, Number(payload.index) || 0) });
      return { ok: true };

    case 'overlay.command': await ctrl.handleOverlayCommand(payload); return { ok: true };
    case 'overlay.resize': ctrl.onOverlayResize(payload.width, payload.height); return { ok: true };
    // Lets the overlay view catch up when it finished loading after an overlay was already opened.
    case 'overlay.get': {
      const o = ctrl.overlay;
      if (!o) return { ok: true, overlay: null };
      return { ok: true, overlay: { type: 'overlay:show', id: o.id, kind: o.kind, modal: !!o.modal, rect: o.rect, size: o.size, anchor: o.anchor, data: ctrl._overlayData() } };
    }
    // ── Tabs ────────────────────────────────────────────────────
    case 'tabs.action': return await handleTabsAction(appCtx, ctrl, payload);
    case 'tabs.menu': {
      const tab = ctrl.tabs.get(payload.id);
      if (!tab) return { ok: false };
      const p = windowPoint(ctrl, role, payload.x, payload.y);
      ctrl.showTabContextMenu(tab, p.x, p.y);
      return { ok: true };
    }
    case 'tabs.groupMenu': {
      const g = ctrl.tabs.getGroup(payload.id);
      if (!g) return { ok: false };
      const p = windowPoint(ctrl, role, payload.x, payload.y);
      const items = [
        { id: 'g:toggle', label: g.collapsed ? t('groups.expand') : t('groups.collapse') },
        { id: 'g:rename', label: t('groups.rename'), icon: 'edit' },
        { separator: true },
        { id: 'g:delete', label: t('groups.delete'), icon: 'trash', danger: true }
      ];
      ctrl.openPointMenu({ items, x: p.x, y: p.y, width: 230, focusReturn: 'chrome', onSelect: async (id) => {
        try {
          if (id === 'g:toggle') ctrl.tabs.toggleGroup(g.id);
          else if (id === 'g:rename') {
            const name = await ctrl.prompt({ title: t('groups.rename'), label: t('tabs.groupNameLabel'), value: g.name, maxLength: 40 });
            if (name) ctrl.tabs.renameGroup(g.id, name);
          } else if (id === 'g:delete') {
            const ok = await ctrl.confirm({ title: t('groups.delete'), message: t('groups.deleteConfirm', { name: g.name }), danger: true });
            if (ok) ctrl.tabs.deleteGroup(g.id);
          }
        } catch (err) { ctrl.setToast(err.message, 'error'); }
      } });
      return { ok: true };
    }
    case 'tabs.workspaceMenu': {
      const ws = ctrl.tabs.workspaces.list.find((w) => w.id === payload.id);
      if (!ws) return { ok: false };
      const p = windowPoint(ctrl, role, payload.x, payload.y);
      const items = [
        { id: 'w:switch', label: t('workspaces.switch') },
        { id: 'w:rename', label: t('workspaces.rename'), icon: 'edit' },
        { separator: true },
        { id: 'w:delete', label: t('workspaces.delete'), icon: 'trash', danger: true, disabled: ctrl.tabs.workspaces.list.length <= 1 }
      ];
      ctrl.openPointMenu({ items, x: p.x, y: p.y, width: 230, focusReturn: 'chrome', onSelect: async (id) => {
        try {
          if (id === 'w:switch') ctrl.tabs.switchWorkspace(ws.id);
          else if (id === 'w:rename') {
            const name = await ctrl.prompt({ title: t('workspaces.rename'), label: t('workspaces.nameLabel'), value: ws.name, maxLength: 40 });
            if (name) ctrl.tabs.renameWorkspace(ws.id, name);
          } else if (id === 'w:delete') {
            const ok = await ctrl.confirm({ title: t('workspaces.delete'), message: t('workspaces.deleteConfirm', { name: ws.name }), danger: true });
            if (ok) ctrl.tabs.deleteWorkspace(ws.id);
          }
        } catch (err) { ctrl.setToast(err.message, 'error'); }
      } });
      return { ok: true };
    }

    // ── Bookmarks bar ───────────────────────────────────────────
    case 'bookmarks.open': {
      const b = ctx.bookmarks.items.find((x) => x.id === payload.id);
      if (!b) return { ok: false };
      if (payload.newTab) ctrl.tabs.create({ url: b.url, workspaceId: ctrl.tabs.activeWorkspaceId, background: !!payload.background });
      else ctrl.navigateActive(b.url);
      return { ok: true };
    }
    case 'bookmarks.toggle': ctrl.toggleBookmark(ctrl.tabs.active); return { ok: true };
    case 'bookmarks.menu': {
      const b = ctx.bookmarks.items.find((x) => x.id === payload.id);
      if (!b) return { ok: false };
      const p = windowPoint(ctrl, role, payload.x, payload.y);
      const items = [
        { id: 'b:open', label: t('bookmarks.open') },
        { id: 'b:newtab', label: t('bookmarks.openNewTab') },
        { id: 'b:copy', label: t('context.copyLink'), icon: 'link' },
        { separator: true },
        { id: 'b:edit', label: t('bookmarks.edit'), icon: 'edit' },
        { id: 'b:delete', label: t('bookmarks.remove'), icon: 'trash', danger: true }
      ];
      ctrl.openPointMenu({ items, x: p.x, y: p.y, width: 240, focusReturn: 'chrome', onSelect: async (id) => {
        try {
          if (id === 'b:open') ctrl.navigateActive(b.url);
          else if (id === 'b:newtab') ctrl.tabs.create({ url: b.url, workspaceId: ctrl.tabs.activeWorkspaceId, active: true });
          else if (id === 'b:copy') { clipboard.writeText(b.url); ctrl.setToast(t('toast.copied')); }
          else if (id === 'b:edit') {
            const title = await ctrl.prompt({ title: t('bookmarks.edit'), label: t('bookmarks.titleLabel'), value: b.title || '', maxLength: 300 });
            if (title !== null && title !== undefined) ctx.bookmarks.update(b.id, { title });
          } else if (id === 'b:delete') ctx.bookmarks.remove(b.id);
        } catch (err) { ctrl.setToast(err.message, 'error'); }
      } });
      return { ok: true };
    }

    // ── Sidebar sites ───────────────────────────────────────────
    case 'sidebar.open': {
      const site = (s.get('layout.sidebar.sites', []) || []).find((x) => x.id === payload.id);
      if (!site) return { ok: false };
      const active = ctrl.tabs.active;
      const isNewTab = active && /^pelix:\/\/newtab\/?([?#]|$)/.test(active.url);
      if (isNewTab && !payload.newTab) active.navigate(site.url);
      else ctrl.tabs.create({ url: site.url, workspaceId: ctrl.tabs.activeWorkspaceId, background: !!payload.background, active: !payload.background });
      return { ok: true };
    }
    case 'sidebar.add': {
      let url = String(payload.url || '').trim();
      if (!url) {
        url = await ctrl.prompt({ title: t('sidebar.addTitle'), label: t('sidebar.urlLabel'), placeholder: 'https://example.com', confirmLabel: t('sidebar.add') });
        if (!url) return { ok: true, canceled: true };
      }
      url = String(url).trim();
      if (!/^https?:\/\//i.test(url)) {
        if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(url)) url = `https://${url}`; else { ctrl.setToast(t('sidebar.invalidUrl'), 'error'); return { ok: false }; }
      }
      if (!/^https?:\/\//i.test(url)) { ctrl.setToast(t('sidebar.invalidUrl'), 'error'); return { ok: false }; }
      const sites = (s.get('layout.sidebar.sites', []) || []).slice();
      if (sites.length >= 30) { ctrl.setToast(t('sidebar.limit'), 'error'); return { ok: false }; }
      const host = getHostname(url);
      const entry = { id: uid('site'), title: String(payload.title || '').trim().slice(0, 40) || host.replace(/^www\./, ''), url, icon: '' };
      sites.push(entry);
      s.set('layout.sidebar.sites', sites, { immediate: true });
      return { ok: true, site: entry };
    }
    case 'sidebar.menu': {
      const site = (s.get('layout.sidebar.sites', []) || []).find((x) => x.id === payload.id);
      if (!site) return { ok: false };
      const p = windowPoint(ctrl, role, payload.x, payload.y);
      const items = [
        { id: 's:open', label: t('sidebar.openHere') },
        { id: 's:newtab', label: t('bookmarks.openNewTab') },
        { id: 's:copy', label: t('context.copyLink'), icon: 'link' },
        { separator: true },
        { id: 's:remove', label: t('sidebar.remove'), icon: 'trash', danger: true }
      ];
      ctrl.openPointMenu({ items, x: p.x, y: p.y, width: 230, focusReturn: 'chrome', onSelect: (id) => {
        if (id === 's:open') { const a = ctrl.tabs.active; if (a) a.navigate(site.url); }
        else if (id === 's:newtab') ctrl.tabs.create({ url: site.url, workspaceId: ctrl.tabs.activeWorkspaceId, active: true });
        else if (id === 's:copy') { clipboard.writeText(site.url); ctrl.setToast(t('toast.copied')); }
        else if (id === 's:remove') {
          s.set('layout.sidebar.sites', (s.get('layout.sidebar.sites', []) || []).filter((x) => x.id !== site.id), { immediate: true });
        }
      } });
      return { ok: true };
    }

    // ── Music / game / site protection / panels ────────────────
    case 'music': {
      const res = await ctx.music.command(payload.action, { value: payload.value, service: payload.service, tabId: payload.tabId });
      if (!res.ok && res.error) ctrl.setToast(res.error, 'error');
      return { ok: true, result: res };
    }
    case 'site.protection': {
      const host = getHostname(ctrl.tabs.active ? ctrl.tabs.active.url : '');
      if (!host) return { ok: false };
      const enabled = !ctrl.network.isWhitelisted(host);
      await ctrl.network.setSiteProtection(host, enabled);
      ctrl.setToast(t(enabled ? 'toast.protectionOn' : 'toast.protectionOff', { host }));
      return { ok: true, enabled };
    }
    case 'site.menu': {
      const host = getHostname(ctrl.tabs.active ? ctrl.tabs.active.url : '');
      if (!host) return { ok: false };
      const p = windowPoint(ctrl, role, payload.x, payload.y);
      const whitelisted = ctrl.network.isWhitelisted(host);
      const items = [
        { header: host },
        { id: 'sp:toggle', label: whitelisted ? t('shield.enable') : t('shield.disable'), icon: whitelisted ? 'shield' : 'shieldOff' }
      ];
      ctrl.openPointMenu({ items, x: p.x, y: p.y, width: 260, focusReturn: 'chrome', onSelect: async (id) => {
        if (id === 'sp:toggle') await ctrl.network.setSiteProtection(host, whitelisted);
      } });
      return { ok: true };
    }
    // ── Toolbar layout (drag/resize/hide buttons; same model as the settings editor) ──
    case 'toolbar.layout': {
      const layout = saveLayout(ctx, payload || {});
      return { ok: true, layout };
    }
    case 'toolbar.menu': {
      const p = windowPoint(ctrl, role, payload && payload.x, payload && payload.y);
      const items = [
        { id: 'tb:edit', label: t('toolbar.edit'), icon: 'layout' },
        { id: 'tb:reset', label: t('toolbar.menuReset'), icon: 'refresh' },
        { separator: true },
        { id: 'tb:settings', label: t('toolbar.menuSettings'), icon: 'settings' }
      ];
      ctrl.openPointMenu({ items, x: p.x, y: p.y, width: 280, focusReturn: 'chrome', tag: 'toolbar', onSelect: (itemId) => {
        if (itemId === 'tb:edit') ctrl._sendToChrome({ type: 'toolbar-edit', on: true });
        else if (itemId === 'tb:reset') resetLayout(ctx);
        else if (itemId === 'tb:settings') ctrl.openInternal('settings', { hash: 'layout' });
      } });
      return { ok: true };
    }
    case 'panel': {
      const rect = rectToWindow(ctrl, role, payload.rect);
      const kind = payload.kind;
      if (ctrl.overlay && ((kind === 'mainMenu' && ctrl.overlay.kind === 'menu' && ctrl.overlay.tag !== 'windows') || (kind === 'windows' && ctrl.overlay.kind === 'menu' && ctrl.overlay.tag === 'windows') || (kind === 'downloads' && ctrl.overlay.kind === 'downloads') || (kind === 'extensions' && ctrl.overlay.kind === 'extensions'))) {
        ctrl.closeOverlay(); return { ok: true, closed: true };
      }
      if (kind === 'mainMenu') ctrl.openMainMenu(rect);
      else if (kind === 'windows') ctrl.openWindowsMenu(rect);
      else if (kind === 'downloads') ctrl.openDownloadsPanel(rect);
      else if (kind === 'extensions') ctrl.openExtensionsPanel(rect);
      return { ok: true };
    }
    // ── Extension toolbar actions & popups ─────────────────────
    case 'extension.action': {
      const rect = rectToWindow(ctrl, role, payload.rect);
      const res = await ctrl.toggleExtensionAction(payload.id, rect);
      return { ok: !!(res && res.ok), closed: !!(res && res.closed), noPopup: !!(res && res.noPopup) };
    }
    case 'extension.popup': {
      if (payload.cmd === 'close') ctrl.closeExtensionPopup(payload.focus === true);
      return { ok: true };
    }
    case 'extension.menu': {
      const p = windowPoint(ctrl, role, payload.x, payload.y);
      ctrl.openExtensionMenu(payload.id, p.x, p.y);
      return { ok: true };
    }

    default:
      return { ok: false, error: `unknown_method:${method}` };
  }
}

async function handleTabsAction(appCtx, ctrl, payload) {
  const tabs = ctrl.tabs;
  const s = ctrl.ctx.settings;
  const t = (k, v) => ctrl.ctx.t(k, v);
  const cmd = payload.cmd;
  const id = payload.id;
  switch (cmd) {
    case 'new': {
      const wsId = payload.workspaceId || tabs.activeWorkspaceId;
      if (wsId !== tabs.activeWorkspaceId) tabs.switchWorkspace(wsId);
      tabs.create({ url: ctrl._startUrl(), workspaceId: wsId, active: true });
      return { ok: true };
    }
    case 'newInWorkspace': {
      if (!tabs.workspaces.list.some((w) => w.id === payload.workspaceId)) return { ok: false };
      tabs.switchWorkspace(payload.workspaceId);
      tabs.create({ url: ctrl._startUrl(), workspaceId: payload.workspaceId, active: true });
      return { ok: true };
    }
    case 'close': return { ok: tabs.close(id) };
    case 'activate': return { ok: !!ctrl.activateTab(id) };
    case 'wake': return { ok: tabs.wake(id) };
    case 'sleep': return { ok: await tabs.sleep(id, { reason: 'manual', force: true }) };
    case 'pin': return { ok: true, value: tabs.pin(id) };
    case 'mute': return { ok: true, value: tabs.mute(id) };
    case 'duplicate': return { ok: !!tabs.duplicate(id) };
    case 'reload': { const tab = tabs.get(id); if (tab) tab.reload(!!payload.hard); return { ok: true }; }
    case 'closeOthers': tabs.setActive(id, { silent: true }); tabs.closeOthers(id); return { ok: true };
    case 'closeToRight': tabs.closeToRight(id); return { ok: true };
    case 'reorder': return { ok: tabs.reorder(Array.isArray(payload.ids) ? payload.ids : []) };
    case 'activatePane': {
      const tab = tabs.get(id);
      if (!tab) return { ok: false };
      if (ctrl.panes.secondary === id) { ctrl.focusPane(1); return { ok: true }; }
      return { ok: !!ctrl.activateTab(id) };
    }
    case 'toggleSecondary': {
      const tab = tabs.get(id);
      if (!tab) return { ok: false };
      // Split-pane action from the tab menu: put this tab into the second pane or close the split.
      if (ctrl.panes.secondary === id) { ctrl.closeSplit(); return { ok: true }; }
      if (tab.workspaceId !== tabs.activeWorkspaceId) tabs.switchWorkspace(tab.workspaceId);
      if (tabs.activeId === tab.id) ctrl.startSplit(); else ctrl.setSplitSecondary(tab.id);
      return { ok: true };
    }
    case 'split':
      ctrl.closeTransientOverlay();
      ctrl.startSplit();
      return { ok: true, secondary: ctrl.panes.secondary };
    case 'unsplit': ctrl.closeSplit(); return { ok: true };
    case 'splitFocus': ctrl.focusPane(payload.index === 1 ? 1 : 0); return { ok: true };
    case 'splitRatio': ctrl.setSplitRatio(payload.ratio); return { ok: true };
    case 'splitterDown': ctrl.openSplitterDrag(); return { ok: true };
    case 'group.toggle': tabs.toggleGroup(id); return { ok: true };
    case 'group.new': {
      let name = payload.name;
      if (!name) name = await ctrl.prompt({ title: t('tabs.newGroup'), label: t('tabs.groupNameLabel'), placeholder: t('tabs.groupNamePlaceholder'), maxLength: 40 });
      if (!name) return { ok: true, canceled: true };
      const g = tabs.createGroup({ name, workspaceId: payload.workspaceId || tabs.activeWorkspaceId, color: GROUP_COLORS[tabs.groups.length % GROUP_COLORS.length] });
      return { ok: true, group: g };
    }
    case 'group.assign': tabs.assignTab(payload.tabId, payload.groupId || ''); return { ok: true };
    case 'workspace.new': {
      let name = payload.name;
      if (!name) name = await ctrl.prompt({ title: t('workspaces.new'), label: t('workspaces.nameLabel'), placeholder: t('workspaces.namePlaceholder'), maxLength: 40 });
      if (!name) return { ok: true, canceled: true };
      const w = tabs.createWorkspace(name);
      tabs.switchWorkspace(w.id);
      if (!tabs.inWorkspace(w.id).length) tabs.create({ url: ctrl._startUrl(), workspaceId: w.id, active: true });
      return { ok: true, workspace: w };
    }
    case 'workspace.switch': return { ok: tabs.switchWorkspace(id) };
    case 'workspace.rename': {
      const name = payload.name || await ctrl.prompt({ title: t('workspaces.rename'), label: t('workspaces.nameLabel'), value: (tabs.workspaces.list.find((w) => w.id === id) || {}).name || '', maxLength: 40 });
      if (name) tabs.renameWorkspace(id, name);
      return { ok: true };
    }
    case 'workspace.delete': {
      const w = tabs.workspaces.list.find((x) => x.id === id);
      if (!w) return { ok: false };
      const ok = await ctrl.confirm({ title: t('workspaces.delete'), message: t('workspaces.deleteConfirm', { name: w.name }), danger: true });
      if (!ok) return { ok: true, canceled: true };
      try { tabs.deleteWorkspace(id); } catch (err) { ctrl.setToast(err.message, 'error'); }
      try { await ctrl.ctx.disposeWorkspaceSession(id); } catch (_) {}
      return { ok: true };
    }
    case 'moveToWorkspace': {
      const tab = tabs.get(id);
      if (!tab || !tabs.workspaces.list.some((w) => w.id === payload.workspaceId)) return { ok: false };
      const moved = tab.workspaceId !== payload.workspaceId;
      tab.workspaceId = payload.workspaceId;
      tab.groupId = '';
      // A moved tab must reload in the target workspace's session, not keep the old one.
      if (moved) { try { tab.destroyView(); } catch (_) {} }
      if (tab.id === ctrl.panes.secondary) ctrl.panes.secondary = null;
      if (ctrl.activeByWorkspace.get(tab.workspaceId) === tab.id && payload.workspaceId !== tabs.activeWorkspaceId) ctrl.activeByWorkspace.delete(payload.workspaceId);
      ctrl.scheduleSessionSave();
      ctrl.tabsChanged();
      return { ok: true };
    }
    default: return { ok: false, error: `unknown_tab_cmd:${cmd}` };
  }
}

async function handleCall(appCtx, event, method, payload) {
  try {
    const wc = event.sender;
    if (event.senderFrame && wc.mainFrame && event.senderFrame !== wc.mainFrame) return { ok: false, error: 'forbidden_frame' };
    if (typeof method !== 'string' || method.length > 80) return { ok: false, error: 'bad_method' };
    const wm = appCtx.windows;
    const ui = wm.findUiByWebContents(wc);
    if (ui) return await handleUi(appCtx, ui.controller, ui.role, method, payload || {});
    const found = wm.findTabByWebContents(wc);
    if (found && found.tab.wc === wc) {
      const { controller, tab } = found;
      if (/^pelix:\/\//i.test(tab.url)) return await handleInternal(appCtx, controller, tab, method, payload || {});
      if (/^https?:/i.test(tab.url)) return await handlePage(appCtx, controller, tab, method, payload || {});
    }
    return { ok: false, error: 'forbidden' };
  } catch (err) {
    log().warn('ipc call failed', method, err && err.message);
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

function registerIpc(appCtx) {
  if (registered) return;
  registered = true;
  ipcMain.handle('pelix:call', (event, method, payload) => handleCall(appCtx, event, method, payload));

  // Extension action popup preload (sandboxed, extension session): only its own main frame is accepted.
  const popupSender = (event) => {
    try {
      const wc = event.sender;
      if (!wc || event.senderFrame !== wc.mainFrame) return null;
      const found = appCtx.windows.findExtPopupByWebContents(wc);
      return found ? found.controller : null;
    } catch (_) { return null; }
  };
  ipcMain.on('pelix-ext-popup-info', (event) => {
    let info = null;
    try { const ctrl = popupSender(event); if (ctrl) info = ctrl._popupInfoFor(event.sender); } catch (_) { info = null; }
    event.returnValue = info || null;
  });
  ipcMain.on('pelix-ext-popup-size', (event, size) => {
    const ctrl = popupSender(event);
    if (!ctrl || !size || typeof size !== 'object') return;
    try { ctrl.onExtensionPopupSize(event.sender, { width: Number(size.width), height: Number(size.height) }); } catch (_) {}
  });
  ipcMain.on('pelix-ext-popup-command', (event, cmd) => {
    const ctrl = popupSender(event);
    if (ctrl && cmd === 'close') { try { ctrl.closeExtensionPopup(true); } catch (_) {} }
  });
}

module.exports = { registerIpc };
