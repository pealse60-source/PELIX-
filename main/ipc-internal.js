'use strict';
// IPC handlers for internal pages (pelix://…) and web pages (page-preload).
const fs = require('fs');
const path = require('path');
const { dialog, shell } = require('electron');
const { loadLocale, availableLocales } = require('./i18n');
const { deepMerge, clone } = require('./store');
const { log } = require('./logger');
const { saveLayout: saveToolbarLayout } = require('./toolbar-layout');
const { saveLayout: saveNewtabLayout } = require('./newtab-layout');
const themeCodec = require('./theme-codec');
const crypto = require('crypto');

function savedThemes(s) {
  return themeCodec.sanitizeSavedThemes(s.get('personalization.customThemes', []));
}
function saveThemes(s, list) {
  s.set('personalization.customThemes', themeCodec.sanitizeSavedThemes(list), { immediate: true });
}
function newThemeEntry(name, theme, wallpaper) {
  return {
    id: `th-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    name, theme, wallpaper: wallpaper || null, createdAt: Date.now()
  };
}

function mergedDict(lang) {
  const code = availableLocales().includes(lang) ? lang : 'ru';
  const base = loadLocale('ru');
  if (code === 'ru') return clone(base);
  return deepMerge(base, loadLocale(code));
}

function originOf(url) {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch (_) { return ''; }
}

const BAD_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);
function validSettingPath(p) {
  if (typeof p !== 'string' || !p || p.length > 200) return false;
  return p.split('.').every((seg) => seg && !BAD_SEGMENTS.has(seg) && /^[A-Za-z0-9_-]+$/.test(seg));
}

async function handleInternal(appCtx, ctrl, tab, method, payload) {
  const ctx = ctrl.ctx;
  const s = ctx.settings;
  switch (method) {
    case 'i18n.dict':
      return { ok: true, lang: s.get('language', 'ru'), dict: mergedDict(payload.lang || ctx.language) };
    case 'state.get':
      return { ok: true, state: ctrl.buildChromeState(), tabId: tab.id, role: 'internal' };
    case 'open':
      return { ok: ctrl.openUrl(String(payload.url || ''), { newTab: !!payload.newTab }) };
    case 'action':
      await ctrl.runAction(payload.id, { tab, arg: payload.arg });
      return { ok: true };
    case 'settings.set': {
      if (!validSettingPath(payload.path)) return { ok: false, error: 'invalid_path' };
      s.set(payload.path, payload.value, { immediate: true });
      return { ok: true };
    }

    // ── Toolbar editor (settings page + direct edit mode on the toolbar) ──
    case 'toolbar.layout': {
      const layout = saveToolbarLayout(ctx, payload || {});
      return { ok: true, layout };
    }
    case 'toolbar.edit': {
      ctrl._sendToChrome({ type: 'toolbar-edit', on: true });
      return { ok: true };
    }

    // ── New tab rail editor (settings page + direct edit mode on the new tab page) ──
    case 'newtab.layout': {
      const layout = saveNewtabLayout(ctx, payload || {});
      return { ok: true, layout };
    }

    // ── History / bookmarks ──────────────────────────────────────
    case 'history.list': return { ok: true, items: ctx.history.search(String(payload.query || ''), Math.min(1000, Number(payload.limit) || 300)) };
    case 'history.remove': return { ok: ctx.history.remove(String(payload.id || '')) };
    case 'history.clear': ctx.history.clear(Number(payload.since) || 0); return { ok: true };
    case 'bookmarks.list': return { ok: true, items: ctx.bookmarks.list() };
    case 'bookmarks.add': {
      if (ctrl.isPrivate) return { ok: false, error: ctx.t('bookmark.privateHint') };
      const b = ctx.bookmarks.add({ url: payload.url, title: payload.title });
      return { ok: true, item: b };
    }
    case 'bookmarks.update': { const b = ctx.bookmarks.update(payload.id, payload.patch || {}); return { ok: true, item: b }; }
    case 'bookmarks.remove': return { ok: ctx.bookmarks.remove(payload.id) };

    // ── Downloads ────────────────────────────────────────────────
    case 'downloads.list': return { ok: true, ...ctx.downloads.getSnapshot() };
    case 'downloads.cmd': {
      const dl = ctx.downloads;
      const id = payload.id;
      const action = payload.action;
      let result = null;
      if (action === 'pause') result = dl.pause(id);
      else if (action === 'resume') result = dl.resume(id);
      else if (action === 'cancel') result = dl.cancel(id);
      else if (action === 'retry') result = dl.retry(id);
      else if (action === 'remove') result = dl.remove(id);
      else if (action === 'clearFinished') result = dl.clearFinished();
      else if (action === 'openFolder') result = dl.openFolder(id);
      else if (action === 'openFile') result = await dl.openFile(id);
      else if (action === 'scan') result = await dl.scanFile(id);
      else if (action === 'openDir') { try { await shell.openPath(dl.downloadDir); } catch (err) { result = { ok: false, error: err.message }; } }
      else return { ok: false, error: 'unknown_action' };
      return { ok: true, result };
    }

    // ── Passwords ────────────────────────────────────────────────
    case 'passwords.status': return { ok: true, status: ctx.passwords.status() };
    case 'passwords.list': {
      if (ctx.passwords.locked) return { ok: false, locked: true, error: ctx.t('password.errorLocked') };
      return { ok: true, items: ctx.passwords.list(), status: ctx.passwords.status() };
    }
    case 'passwords.setup': {
      const master = String(payload.master || '');
      if (ctx.passwords.initialized) return { ok: false, error: ctx.t('password.errorExists') };
      if (master.length < 8) return { ok: false, error: ctx.t('password.errorShort') };
      ctx.passwords.setup(master);
      return { ok: true, status: ctx.passwords.status(), items: ctx.passwords.list() };
    }
    case 'passwords.unlock': {
      const master = String(payload.master || '');
      if (!ctx.passwords.initialized) return { ok: false, error: ctx.t('password.errorNotSetup') };
      if (!master) return { ok: false, error: ctx.t('password.errorEmpty') };
      try { ctx.passwords.unlock(master); } catch (_) { return { ok: false, error: ctx.t('password.errorWrong') }; }
      return { ok: true, status: ctx.passwords.status(), items: ctx.passwords.list() };
    }
    case 'passwords.lock': ctx.passwords.lock(); return { ok: true, status: ctx.passwords.status() };
    case 'passwords.add': {
      if (ctx.passwords.locked) return { ok: false, locked: true, error: ctx.t('password.errorLocked') };
      const origin = String(payload.origin || '').trim();
      const username = String(payload.username || '').trim();
      const password = String(payload.password || '');
      if (!/^https?:\/\/[^/\s]+/i.test(origin) || !username || !password) return { ok: false, error: ctx.t('password.errorFields') };
      const item = ctx.passwords.add({ origin: origin.replace(/\/+$/, ''), username, password, name: String(payload.name || '').trim() });
      return { ok: true, item, status: ctx.passwords.status() };
    }
    case 'passwords.update': {
      if (ctx.passwords.locked) return { ok: false, locked: true, error: ctx.t('password.errorLocked') };
      const patch = payload.patch || {};
      const clean = {};
      if (patch.origin !== undefined) {
        const origin = String(patch.origin || '').trim();
        if (!/^https?:\/\/[^/\s]+/i.test(origin)) return { ok: false, error: ctx.t('password.errorFields') };
        clean.origin = origin.replace(/\/+$/, '');
      }
      if (patch.username !== undefined) { clean.username = String(patch.username).trim(); if (!clean.username) return { ok: false, error: ctx.t('password.errorFields') }; }
      if (patch.password !== undefined && patch.password !== '') clean.password = String(patch.password);
      if (patch.name !== undefined) clean.name = String(patch.name).trim().slice(0, 120);
      try { const item = ctx.passwords.update(payload.id, clean); return { ok: true, item }; }
      catch (_) { return { ok: false, error: ctx.t('password.errorNotFound') }; }
    }
    case 'passwords.remove': { const removed = ctx.passwords.remove(payload.id); return { ok: true, removed }; }
    case 'passwords.reset': ctx.passwords.reset(); return { ok: true, status: ctx.passwords.status() };

    // ── Monitor / weather ───────────────────────────────────────
    // ── Music controls (used by the new tab player widget) ──────
    case 'music': {
      const res = await ctx.music.command(payload.action, { value: payload.value, service: payload.service, tabId: payload.tabId });
      return { ok: !!(res && res.ok), result: res || null, error: (res && res.error) || '' };
    }
    case 'monitor.subscribe': appCtx.monitor.setConsumer(`monitor-${tab.id}`, true); return { ok: true };
    case 'monitor.unsubscribe': appCtx.monitor.setConsumer(`monitor-${tab.id}`, false); return { ok: true };
    case 'monitor.sample': return { ok: true, sample: appCtx.monitor.getSample() };
    case 'weather.get': return { ok: true, ...(await ctx.weather.get(!!payload.force)) };
    case 'weather.search': return { ok: true, ...(await ctx.weather.searchCity(payload.query)) };

    // ── Media library ───────────────────────────────────────────
    case 'media.list': {
      const kind = String(payload.kind || 'wallpapers');
      return { ok: true, items: ctx.mediaLib.list(kind, { refresh: !!payload.refresh }) };
    }
    case 'media.import': {
      const kind = ['wallpapers', 'sounds', 'cursors'].includes(payload.kind) ? payload.kind : 'wallpapers';
      const filters = kind === 'sounds' ? [{ name: 'Audio', extensions: ['wav', 'mp3', 'ogg', 'oga', 'm4a', 'flac'] }]
        : kind === 'cursors' ? [{ name: 'Cursors', extensions: ['cur', 'ani', 'png'] }]
          : [{ name: 'Images and video', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'mp4', 'webm', 'm4v'] }, { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'] }, { name: 'Video', extensions: ['mp4', 'webm', 'm4v'] }];
      let res;
      try { res = await dialog.showOpenDialog(ctrl.win, { title: ctx.t('media.importTitle'), properties: ['openFile', 'multiSelections'], filters }); }
      catch (_) { res = await dialog.showOpenDialog({ title: ctx.t('media.importTitle'), properties: ['openFile', 'multiSelections'], filters }); }
      if (res.canceled || !res.filePaths.length) return { ok: true, canceled: true, imported: [], skipped: [], items: ctx.mediaLib.list(kind) };
      const out = ctx.mediaLib.import(kind, res.filePaths);
      appCtx.windows.broadcastState();
      return { ok: true, ...out, items: ctx.mediaLib.list(kind) };
    }
    case 'media.remove': {
      const out = ctx.mediaLib.remove(String(payload.kind || ''), String(payload.file || ''));
      appCtx.windows.broadcastState();
      return { ok: out.ok, error: out.error, items: ctx.mediaLib.list(payload.kind) };
    }
    case 'media.openFolder': {
      const dir = ctx.mediaLib.dir(String(payload.kind || 'wallpapers'));
      fs.mkdirSync(dir, { recursive: true });
      await shell.openPath(dir);
      return { ok: true };
    }

    // ── Theme library (Settings → Appearance → My themes) ───────
    case 'theme.save': {
      const name = themeCodec.cleanName(payload.name);
      if (!name) return { ok: false, error: 'invalid_name' };
      const list = savedThemes(s);
      const bundle = themeCodec.buildThemeBundle(s.get(), name);
      const idx = list.findIndex((x) => x.name.toLowerCase() === name.toLowerCase());
      let item;
      if (idx >= 0) {
        item = { ...list[idx], name, theme: bundle.theme, wallpaper: bundle.wallpaper, createdAt: bundle.savedAt };
        list[idx] = item;
      } else {
        if (list.length >= themeCodec.MAX_THEMES) return { ok: false, error: 'limit_reached' };
        item = { id: `th-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`, name, theme: bundle.theme, wallpaper: bundle.wallpaper, createdAt: bundle.savedAt };
        list.unshift(item);
      }
      saveThemes(s, list);
      appCtx.windows.broadcastState();
      return { ok: true, item, themes: savedThemes(s) };
    }
    case 'theme.apply': {
      const item = savedThemes(s).find((x) => x.id === String(payload.id || ''));
      if (!item) return { ok: false, error: 'not_found' };
      const applied = themeCodec.applyPatch(s, themeCodec.bundlePatch(item));
      appCtx.windows.broadcastState();
      return { ok: true, id: item.id, applied };
    }
    case 'theme.remove': {
      const id = String(payload.id || '');
      const list = savedThemes(s);
      const next = list.filter((x) => x.id !== id);
      if (next.length === list.length) return { ok: false, error: 'not_found' };
      saveThemes(s, next);
      appCtx.windows.broadcastState();
      return { ok: true, themes: next };
    }
    case 'theme.export': {
      const item = savedThemes(s).find((x) => x.id === String(payload.id || ''));
      if (!item) return { ok: false, error: 'not_found' };
      const bundle = {
        format: themeCodec.FORMAT, version: themeCodec.VERSION, name: item.name,
        savedAt: Date.now(), theme: item.theme, wallpaper: item.wallpaper || null
      };
      const opts = {
        title: ctx.t('settings.themeLib.export'),
        defaultPath: path.join(appCtx.userDataDir, themeCodec.slugify(item.name)),
        filters: [{ name: ctx.t('settings.themeLib.fileType'), extensions: ['json'] }]
      };
      let res;
      try { res = await dialog.showSaveDialog(ctrl.win, opts); } catch (_) { res = await dialog.showSaveDialog(opts); }
      if (!res || res.canceled || !res.filePath) return { ok: true, canceled: true };
      try { fs.writeFileSync(res.filePath, JSON.stringify(bundle, null, 2), 'utf8'); }
      catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
      return { ok: true, path: res.filePath };
    }
    case 'theme.import': {
      const opts = {
        title: ctx.t('settings.themeLib.import'),
        properties: ['openFile'],
        filters: [{ name: ctx.t('settings.themeLib.fileType'), extensions: ['json'] }]
      };
      let res;
      try { res = await dialog.showOpenDialog(ctrl.win, opts); } catch (_) { res = await dialog.showOpenDialog(opts); }
      if (!res || res.canceled || !res.filePaths || !res.filePaths.length) return { ok: true, canceled: true };
      let raw;
      try {
        const st = fs.statSync(res.filePaths[0]);
        if (!st.isFile()) return { ok: false, error: 'read_failed' };
        if (st.size > themeCodec.MAX_IMPORT_BYTES) return { ok: false, error: 'too_large' };
        raw = fs.readFileSync(res.filePaths[0], 'utf8');
      } catch (_) { return { ok: false, error: 'read_failed' }; }
      const parsed = themeCodec.parseThemeBundle(raw);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const list = savedThemes(s);
      if (list.length >= themeCodec.MAX_THEMES) return { ok: false, error: 'limit_reached' };
      const name = themeCodec.uniqueThemeName(list, parsed.bundle.name || ctx.t('settings.themeLib.defaultName'));
      const item = newThemeEntry(name, parsed.bundle.theme, parsed.bundle.wallpaper);
      saveThemes(s, [item, ...list]);
      themeCodec.applyPatch(s, themeCodec.bundlePatch(item));
      appCtx.windows.broadcastState();
      return { ok: true, item, applied: themeCodec.bundlePatch(item), themes: savedThemes(s) };
    }

    // ── Shell paths ─────────────────────────────────────────────
    case 'shell.openDir': {
      const map = {
        downloads: ctx.downloads.downloadDir, screenshots: ctx.screenshot.directory, logs: path.join(appCtx.userDataDir, 'logs'),
        profile: ctx.dir, userData: appCtx.userDataDir, wallpapers: ctx.mediaLib.dir('wallpapers'), sounds: ctx.mediaLib.dir('sounds'), cursors: ctx.mediaLib.dir('cursors')
      };
      const dir = map[payload.target];
      if (!dir) return { ok: false, error: 'unknown_target' };
      fs.mkdirSync(dir, { recursive: true });
      await shell.openPath(dir);
      return { ok: true };
    }
    case 'shell.showItem': {
      const file = String(payload.path || '');
      const roots = [ctx.downloads.downloadDir, ctx.screenshot.directory].map((p) => path.resolve(p));
      const resolved = path.resolve(file);
      if (!roots.some((r) => resolved === r || resolved.startsWith(r + path.sep))) return { ok: false, error: 'forbidden' };
      if (fs.existsSync(resolved)) shell.showItemInFolder(resolved);
      return { ok: true };
    }

    // ── Backups / session ───────────────────────────────────────
    case 'backups.list': return { ok: true, backups: ctx.sessionStore.listBackups(), settings: clone(s.get('backups', {})) };
    case 'backups.create': { const r = ctx.sessionStore.createBackup('manual'); return { ok: true, backup: r, backups: ctx.sessionStore.listBackups() }; }
    case 'backups.restore': {
      try { const r = await ctx.sessionStore.restoreBackup(payload.file); return { ok: true, ...r }; }
      catch (err) { return { ok: false, error: err.message }; }
    }
    case 'backups.openFolder': { fs.mkdirSync(ctx.sessionStore.backupsDir, { recursive: true }); await shell.openPath(ctx.sessionStore.backupsDir); return { ok: true }; }

    // ── Profiles ────────────────────────────────────────────────
    case 'profiles.list': return { ok: true, profiles: appCtx.profiles.list(), activeId: appCtx.profiles.activeId };
    case 'profiles.create': {
      if (ctrl.isPrivate) return { ok: false, error: ctx.t('profile.noPrivate') };
      const meta = appCtx.profiles.create(String(payload.name || '').trim() || ctx.t('profile.defaultName'), payload.color);
      return { ok: true, profile: meta, profiles: appCtx.profiles.list(), activeId: appCtx.profiles.activeId };
    }
    case 'profiles.rename': {
      const meta = appCtx.profiles.rename(payload.id, payload.name, payload.color);
      appCtx.windows.broadcastState(true);
      return { ok: true, profile: meta, profiles: appCtx.profiles.list() };
    }
    case 'profiles.remove': {
      const id = appCtx.profiles.remove(payload.id);
      appCtx.profiles.removeProfileData(id);
      return { ok: true, removed: id, profiles: appCtx.profiles.list(), activeId: appCtx.profiles.activeId };
    }
    case 'profiles.activate': {
      if (!appCtx.profiles.get(payload.id)) return { ok: false, error: 'not_found' };
      appCtx.relaunchWithProfile(payload.id);
      return { ok: true, relaunching: true };
    }

    // ── Updates ─────────────────────────────────────────────────
    case 'updates.state': return { ok: true, state: appCtx.updater.state() };
    case 'updates.check': return await appCtx.updater.check({ manual: true });
    case 'updates.download': return await appCtx.updater.download();
    case 'updates.install': return await appCtx.updater.runInstaller();
    case 'updates.skip': appCtx.updater.skip(payload.version); return { ok: true };

    // ── Filter lists / blocklist ────────────────────────────────
    case 'filters.update': {
      const res = await ctx.filters.update(!!payload.force);
      if (res && res.ok) s.set('privacy.lastFilterUpdate', Date.now(), { immediate: true });
      appCtx.windows.broadcastState(true);
      return { ok: true, result: res, stats: ctx.filters.stats() };
    }
    case 'filters.updateBlocklist': {
      const res = await ctx.blocklist.update(true);
      if (res && res.skipped === 'auth_key_required') {
        return { ok: false, error: ctx.t('settings.blocklistAuthRequired'), result: res, domains: ctx.blocklist.domains.size };
      }
      if (res && res.ok) s.set('privacy.lastBlocklistUpdate', Date.now(), { immediate: true });
      appCtx.windows.broadcastState(true);
      return { ok: true, result: res, domains: ctx.blocklist.domains.size };
    }
    case 'filters.stats': return { ok: true, stats: ctx.filters.stats(), blocklist: { domains: ctx.blocklist.domains.size, updatedAt: ctx.blocklist.updatedAt }, enabled: { adblock: s.get('privacy.adblockEnabled', true), blocklist: s.get('privacy.blocklistEnabled', true) } };

    // ── Hotkeys / performance / game mode ───────────────────────
    case 'hotkeys.set': return { ok: true, ...appCtx.hotkeys.setBinding(payload.id, payload.accelerator, { force: !!payload.force }) };
    case 'hotkeys.disable': return { ok: true, ...appCtx.hotkeys.disable(payload.id, !!payload.disabled) };
    case 'hotkeys.resetOne': return { ok: true, ...appCtx.hotkeys.resetOne(payload.id) };
    case 'hotkeys.resetAll': return { ok: true, ...appCtx.hotkeys.resetAll() };
    case 'hotkeys.capture': appCtx.hotkeys.setCapture(payload.active ? tab.wc.id : null); return { ok: true };
    case 'perf.setProfile': return { ok: true, ...appCtx.perf.setProfile(payload.id) };
    case 'perf.updateCustom': return { ok: true, ...appCtx.perf.updateCustom(payload.patch || {}) };
    case 'perf.sleepTab': {
      const c = appCtx.windows.getController(payload.windowId) || ctrl;
      const ok = await c.tabs.sleep(payload.id, { reason: 'manual', force: true });
      return { ok: true, slept: ok };
    }
    case 'game.setManual': return { ok: true, ...appCtx.game.setManual(!!payload.active) };
    case 'game.setManualProfile': return { ok: true, ...appCtx.game.setManualProfile(payload.profileId) };
    case 'game.state': return { ok: true, state: appCtx.game.state() };

    // ── Extensions ──────────────────────────────────────────────
    case 'extensions.list': return { ok: true, ...ctx.extensions.list() };
    case 'extensions.cmd': {
      await ctrl._runExtensionCommand(payload || {});
      return { ok: true, ...ctx.extensions.list() };
    }

    // ── Data clearing ───────────────────────────────────────────
    case 'data.clear': {
      const out = { ok: true };
      try {
        if (payload.cache) await ctx.session.clearCache();
        if (payload.storage) await ctx.session.clearStorageData({ storages: payload.cookiesOnly ? ['cookies'] : ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'filesystem'] });
        else if (payload.cookies) await ctx.session.clearStorageData({ storages: ['cookies'] });
        if (payload.history) { ctx.history.clear(0); out.historyRemoved = true; }
        if (payload.downloadsList) { out.downloadsRemoved = ctx.downloads.clearFinished(); }
      } catch (err) { return { ok: false, error: err.message }; }
      appCtx.windows.broadcastState(true);
      return out;
    }

    default:
      return { ok: false, error: `unknown_method:${method}` };
  }
}

async function handlePage(appCtx, ctrl, tab, method, payload) {
  switch (method) {
    case 'page.notification': return await ctrl.handlePageNotification(tab, payload);
    case 'page.notifPermission': return { ok: true, state: ctrl._notifPermissionState(originOf(tab.url)) };
    case 'page.notifRequest': return { ok: true, state: await ctrl.requestNotificationPermission(tab) };
    case 'page.notifClose': ctrl.closePageNotification(payload && payload.id); return { ok: true };
    case 'page.credentials': return { ok: true, ...ctrl.handlePageCredentials(tab) };
    case 'page.passwordSubmit': return await ctrl.handlePagePasswordSubmit(tab, payload);
    default: return { ok: false, error: 'unknown_method' };
  }
}

module.exports = { handleInternal, handlePage, mergedDict, validSettingPath };
