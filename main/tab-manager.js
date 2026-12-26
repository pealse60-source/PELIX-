'use strict';
// Tab collection of one window: tabs, workspaces, groups, closed-tab stack, sleeping.
const { Tab } = require('./tab');
const { siteKey, getHostname, isInternalUrl } = require('./url-utils');
const { clone } = require('./store');
const { log } = require('./logger');

const GROUP_COLORS = ['#ff2a3d', '#ff8a3d', '#ffd23d', '#4ade80', '#38bdf8', '#8b5cf6', '#f472b6', '#94a3b8'];
const MAX_CLOSED_STACK = 30;

function uid(prefix) { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; }

class TabManager {
  constructor(controller) {
    this.controller = controller;
    this.tabs = [];
    this.activeByWorkspace = new Map();
    this.closedStack = [];
  }

  get ctx() { return this.controller.ctx; }
  get settings() { return this.controller.ctx.settings; }

  all() { return this.tabs; }
  get(id) { return this.tabs.find((t) => t.id === id) || null; }

  // ── Workspaces ────────────────────────────────────────────────
  get workspaces() {
    const ws = this.settings.get('workspaces', null) || { activeId: 'default', list: [] };
    if (!Array.isArray(ws.list) || ws.list.length === 0) {
      return { activeId: 'default', list: [{ id: 'default', name: 'Основное', color: '#ff2a3d', icon: 'diamond' }] };
    }
    return ws;
  }
  get activeWorkspaceId() {
    const ws = this.workspaces;
    return ws.list.some((w) => w.id === ws.activeId) ? ws.activeId : ws.list[0].id;
  }
  inWorkspace(wsId) { return this.tabs.filter((t) => t.workspaceId === wsId); }
  visible() { return this.inWorkspace(this.activeWorkspaceId); }

  get active() {
    const wsId = this.activeWorkspaceId;
    const list = this.inWorkspace(wsId);
    const id = this.activeByWorkspace.get(wsId);
    const found = list.find((t) => t.id === id);
    return found || list[0] || null;
  }
  get activeId() { const a = this.active; return a ? a.id : null; }

  setActive(id, { silent = false } = {}) {
    const tab = this.get(id);
    if (!tab) return null;
    if (tab.workspaceId !== this.activeWorkspaceId) {
      this._saveWorkspaces({ ...this.workspaces, activeId: tab.workspaceId });
      this.controller.onWorkspaceChanged(tab.workspaceId);
    }
    this.activeByWorkspace.set(tab.workspaceId, tab.id);
    tab.lastActiveAt = Date.now();
    if (!silent) this.controller.tabsChanged();
    return tab;
  }

  _saveWorkspaces(ws) { this.settings.set('workspaces', ws); this.controller.scheduleSessionSave(); }

  createWorkspace(name, color) {
    const ws = clone(this.workspaces);
    const entry = { id: uid('ws'), name: String(name || '').trim().slice(0, 40) || 'Workspace', color: color || GROUP_COLORS[ws.list.length % GROUP_COLORS.length], icon: 'diamond' };
    ws.list.push(entry);
    this._saveWorkspaces(ws);
    this.controller.tabsChanged();
    return entry;
  }

  renameWorkspace(id, name, color) {
    const ws = clone(this.workspaces);
    const w = ws.list.find((x) => x.id === id);
    if (!w) throw new Error('Пространство не найдено');
    if (name !== undefined && String(name).trim()) w.name = String(name).trim().slice(0, 40);
    if (color) w.color = color;
    this._saveWorkspaces(ws);
    this.controller.tabsChanged();
    return w;
  }

  deleteWorkspace(id) {
    const ws = clone(this.workspaces);
    if (ws.list.length <= 1) throw new Error('Нельзя удалить единственное пространство');
    const idx = ws.list.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error('Пространство не найдено');
    for (const tab of this.inWorkspace(id).slice()) this._remove(tab, false);
    ws.list.splice(idx, 1);
    if (ws.activeId === id) ws.activeId = ws.list[0].id;
    this.activeByWorkspace.delete(id);
    this._saveWorkspaces(ws);
    this.controller.onWorkspaceChanged(ws.activeId);
    this.controller.tabsChanged();
    return { ok: true, activeId: ws.activeId };
  }

  switchWorkspace(id) {
    const ws = clone(this.workspaces);
    if (!ws.list.some((x) => x.id === id)) return false;
    if (ws.activeId === id) return true;
    ws.activeId = id;
    this._saveWorkspaces(ws);
    this.controller.onWorkspaceChanged(id);
    this.controller.tabsChanged();
    return true;
  }

  // ── Groups ────────────────────────────────────────────────────
  get groups() { return this.settings.get('tabs.groups', []) || []; }
  _saveGroups(groups) { this.settings.set('tabs.groups', groups); this.controller.scheduleSessionSave(); }
  groupsForWorkspace(wsId) { return this.groups.filter((g) => !g.workspaceId || g.workspaceId === wsId); }
  getGroup(id) { return this.groups.find((g) => g.id === id) || null; }

  createGroup({ name, color, tabId, workspaceId, autoKey } = {}) {
    const wsId = workspaceId || this.activeWorkspaceId;
    const groups = clone(this.groups);
    const group = {
      id: uid('g'), name: String(name || '').trim().slice(0, 40) || 'Группа',
      color: color || GROUP_COLORS[groups.length % GROUP_COLORS.length], collapsed: false, workspaceId: wsId
    };
    if (autoKey) group.autoKey = autoKey;
    groups.push(group);
    this._saveGroups(groups);
    if (tabId) {
      const tab = this.get(tabId);
      if (tab) { tab.groupId = group.id; tab.workspaceId = wsId; this.controller.scheduleSessionSave(); }
    }
    this.controller.tabsChanged();
    return group;
  }

  renameGroup(id, name, color) {
    const groups = clone(this.groups);
    const g = groups.find((x) => x.id === id);
    if (!g) throw new Error('Группа не найдена');
    if (name !== undefined && String(name).trim()) g.name = String(name).trim().slice(0, 40);
    if (color) g.color = color;
    this._saveGroups(groups);
    this.controller.tabsChanged();
    return g;
  }

  deleteGroup(id) {
    this._saveGroups(clone(this.groups).filter((g) => g.id !== id));
    for (const tab of this.tabs) if (tab.groupId === id) tab.groupId = '';
    this.controller.scheduleSessionSave();
    this.controller.tabsChanged();
    return true;
  }

  toggleGroup(id, collapsed) {
    const groups = clone(this.groups);
    const g = groups.find((x) => x.id === id);
    if (!g) return null;
    g.collapsed = collapsed === undefined ? !g.collapsed : !!collapsed;
    this._saveGroups(groups);
    // If the active tab is hidden inside a collapsed group, switch to a visible tab.
    if (g.collapsed) {
      const active = this.active;
      if (active && active.groupId === id) {
        const next = this.visible().find((t) => t.groupId !== id);
        if (next) this.activeByWorkspace.set(this.activeWorkspaceId, next.id);
      }
    }
    this.controller.tabsChanged();
    return g;
  }

  assignTab(tabId, groupId) {
    const tab = this.get(tabId);
    if (!tab) throw new Error('Вкладка не найдена');
    if (groupId) {
      const g = this.getGroup(groupId);
      if (!g) throw new Error('Группа не найдена');
      tab.groupId = groupId;
      tab.workspaceId = g.workspaceId || tab.workspaceId;
    } else tab.groupId = '';
    // A tab placed into a collapsed group becomes hidden; the layout handles that.
    this.controller.scheduleSessionSave();
    this.controller.tabsChanged();
    return tab;
  }

  applyAutoGroup(tab) {
    if (!this.settings.get('layout.autoGroupBySite', false)) return;
    if (!tab || !/^https?:/i.test(tab.url)) return;
    const host = getHostname(tab.url);
    const key = siteKey(host);
    if (!key) return;
    const wsId = tab.workspaceId;
    const same = this.tabs.filter((t) => t.workspaceId === wsId && /^https?:/i.test(t.url) && siteKey(getHostname(t.url)) === key);
    if (same.length < 2) return;
    let groups = clone(this.groups);
    let group = groups.find((g) => g.autoKey === key && g.workspaceId === wsId);
    if (!group) {
      group = { id: uid('g'), name: key, color: GROUP_COLORS[groups.length % GROUP_COLORS.length], collapsed: false, workspaceId: wsId, autoKey: key };
      groups.push(group);
      this._saveGroups(groups);
    }
    let changed = false;
    for (const t of same) if (!t.groupId) { t.groupId = group.id; changed = true; }
    if (changed) { this.controller.scheduleSessionSave(); this.controller.tabsChanged(); }
  }

  applyAutoGroupAll() {
    for (const tab of this.tabs.slice()) this.applyAutoGroup(tab);
    // Remove automatic groups that no longer have members.
    const groups = clone(this.groups);
    const kept = groups.filter((g) => !g.autoKey || this.tabs.some((t) => t.groupId === g.id));
    if (kept.length !== groups.length) { this._saveGroups(kept); this.controller.tabsChanged(); }
  }

  // ── Tab lifecycle ─────────────────────────────────────────────
  create(opts = {}) {
    const wsId = opts.workspaceId || this.activeWorkspaceId;
    const tab = new Tab(this.controller, { ...opts, workspaceId: wsId });
    if (opts.groupId && this.getGroup(opts.groupId)) tab.groupId = opts.groupId;
    let index = this.tabs.length;
    if (typeof opts.index === 'number' && opts.index >= 0) index = Math.min(index, opts.index);
    this.tabs.splice(index, 0, tab);
    const makeActive = opts.active !== false && !opts.background;
    const wsHasActive = !!this.activeByWorkspace.get(wsId) && this.get(this.activeByWorkspace.get(wsId));
    if (makeActive || !wsHasActive) {
      this.activeByWorkspace.set(wsId, tab.id);
      if (wsId === this.activeWorkspaceId) this.controller.setSplitSecondary(null, { silent: true });
    }
    if (opts.addHistory !== false && !isInternalUrl(tab.url) && !this.controller.isPrivate) {
      // History is recorded by the tab itself after the title is known.
    }
    this.controller.tabsChanged();
    return tab;
  }

  activate(id, { pane } = {}) {
    const tab = this.get(id);
    if (!tab) return null;
    if (pane === 'secondary') return this.controller.setSplitSecondary(id);
    return this.controller.activateTab(id);
  }

  duplicate(id) {
    const tab = this.get(id);
    if (!tab) return null;
    return this.create({ url: tab.url, title: tab.title, favicon: tab.favicon, workspaceId: tab.workspaceId });
  }

  _remove(tab, remember = true) {
    const idx = this.tabs.indexOf(tab);
    if (idx < 0) return;
    if (remember && tab.url) {
      this.closedStack.push({
        url: tab.url, title: tab.title, favicon: tab.favicon, pinned: tab.pinned, groupId: tab.groupId,
        workspaceId: tab.workspaceId, muted: tab.muted
      });
      if (this.closedStack.length > MAX_CLOSED_STACK) this.closedStack.shift();
    }
    this.tabs.splice(idx, 1);
    const wsId = tab.workspaceId;
    if (this.activeByWorkspace.get(wsId) === tab.id) {
      const siblings = this.inWorkspace(wsId);
      const next = siblings[Math.min(idx, siblings.length - 1)] || null;
      if (next) this.activeByWorkspace.set(wsId, next.id); else this.activeByWorkspace.delete(wsId);
    }
    this.controller.onTabRemoved(tab);
    tab.dispose();
    try { this.ctx.music.tabClosed(tab.id); } catch (_) {}
    try { if (this.ctx.app && this.ctx.app.perf) this.ctx.app.perf.onTabWoken(tab); } catch (_) {}
  }

  close(id) {
    const tab = this.get(id);
    if (!tab) return false;
    const sameWs = this.inWorkspace(tab.workspaceId);
    if (sameWs.length <= 1) {
      // Keep the window alive: replace the last tab of the workspace with a fresh start page.
      tab.navigate('pelix://newtab/');
      return true;
    }
    this._remove(tab, true);
    const active = this.active;
    if (active && active.asleep) active.asleep = false;
    this.controller.tabsChanged();
    return true;
  }

  closeOthers(id) {
    for (const t of this.inWorkspace(this.activeWorkspaceId).slice()) if (t.id !== id) this._remove(t, true);
    this.setActive(id, { silent: true });
    this.controller.tabsChanged();
  }

  closeToRight(id) {
    const list = this.visible();
    const idx = list.findIndex((t) => t.id === id);
    if (idx < 0) return;
    for (const t of list.slice(idx + 1)) this._remove(t, true);
    if (!this.visible().some((t) => t.id === this.activeId) && this.get(id)) this.setActive(id, { silent: true });
    this.controller.tabsChanged();
  }

  restoreClosed() {
    const entry = this.closedStack.pop();
    if (!entry) return null;
    return this.create({ ...entry, active: true });
  }

  reorder(orderedIds) {
    const visible = this.visible();
    const visibleSet = new Set(visible.map((t) => t.id));
    if (orderedIds.length !== visible.length || !orderedIds.every((id) => visibleSet.has(id))) return false;
    const slots = [];
    this.tabs.forEach((t, i) => { if (visibleSet.has(t.id)) slots.push(i); });
    const byId = new Map(visible.map((t) => [t.id, t]));
    slots.forEach((slot, i) => { this.tabs[slot] = byId.get(orderedIds[i]); });
    this.controller.scheduleSessionSave();
    this.controller.tabsChanged();
    return true;
  }

  pin(id) {
    const tab = this.get(id);
    if (!tab) return null;
    tab.pinned = !tab.pinned;
    this.controller.scheduleSessionSave();
    this.controller.tabsChanged();
    return tab.pinned;
  }

  mute(id) {
    const tab = this.get(id);
    if (!tab) return null;
    tab.setMuted(!tab.muted);
    this.controller.scheduleSessionSave();
    return tab.muted;
  }

  async sleep(id, { reason = 'manual', force = false } = {}) {
    const tab = this.get(id);
    if (!tab) return false;
    if (tab.asleep) return false;
    if (!tab.view || !tab.wc) return false;
    const panes = this.controller.paneTabIds();
    if (panes.includes(tab.id) && tab.workspaceId === this.activeWorkspaceId) return false;
    if (tab.pinned && !force && reason !== 'manual' && reason !== 'game') return false;
    if (tab.audible && reason !== 'manual') return false;
    if (!/^https?:/i.test(tab.url)) return false;
    const freedKb = await tab.measureMemoryKb();
    tab.destroyView();
    tab.markAsleep(freedKb);
    log().debug('Tab asleep', tab.id, reason, 'freedKiB=' + freedKb);
    try { if (this.ctx.app && this.ctx.app.perf) this.ctx.app.perf.onTabSlept(tab, reason, freedKb); } catch (_) {}
    this.controller.tabsChanged();
    return true;
  }

  wake(id) {
    const tab = this.get(id);
    if (!tab || !tab.asleep) return false;
    tab.asleep = false;
    try { if (this.ctx.app && this.ctx.app.perf) this.ctx.app.perf.onTabWoken(tab); } catch (_) {}
    const panes = this.controller.paneTabIds();
    if (panes.includes(tab.id) && tab.workspaceId === this.activeWorkspaceId) this.controller.layout();
    this.controller.tabsChanged();
    return true;
  }

  // ── Snapshot / restore ────────────────────────────────────────
  snapshot(wsId) {
    const list = this.inWorkspace(wsId);
    return {
      activeTabId: this.activeByWorkspace.get(wsId) || null,
      tabs: list.map((t) => t.serialize())
    };
  }

  restoreWorkspace(wsId, data) {
    const tabs = Array.isArray(data.tabs) ? data.tabs : [];
    let activeTab = null;
    for (const t of tabs) {
      if (!t || !t.url) continue;
      const tab = new Tab(this.controller, {
        url: t.url, title: t.title || '', favicon: t.favicon || '', pinned: !!t.pinned, muted: !!t.muted,
        groupId: t.groupId || '', workspaceId: wsId, zoom: t.zoom || 0, asleep: !!t.asleep
      });
      this.tabs.push(tab);
      if (t.id && t.id === data.activeTabId) activeTab = tab;
      if (!activeTab && !data.activeTabId) activeTab = tab;
    }
    if (!activeTab && this.tabs.length) activeTab = this.tabs[this.tabs.length - 1];
    if (activeTab) this.activeByWorkspace.set(wsId, activeTab.id);
    // Only tabs that are actually visible in the active workspace need views.
    if (wsId === this.activeWorkspaceId && activeTab) activeTab.asleep = activeTab.asleep && /^https?:/i.test(activeTab.url);
  }

  paneTabIds() { return this.controller.paneTabIds(); }
}

module.exports = { TabManager, GROUP_COLORS, uid };
