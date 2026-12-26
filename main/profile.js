'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { JsonStore, atomicWriteJson, readJson, clone, debounce } = require('./store');
const { DEFAULT_SETTINGS, DEFAULT_TILES } = require('./constants');
// Pre-redesign default start-page tiles: a profile still holding exactly this untouched set
// is migrated once to the new reference set; any customised set is preserved as-is.
const LEGACY_DEFAULT_TILE_IDS = [
  'tile-github', 'tile-youtube', 'tile-wikipedia', 'tile-habr', 'tile-vk', 'tile-yandex',
  'tile-telegram', 'tile-gmail', 'tile-twitch', 'tile-ozon', 'tile-pikabu'
];

function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

function makeProfileMeta(name, color = '#ff2a3d') {
  return { id: `p-${crypto.randomBytes(5).toString('hex')}`, name: String(name || 'Профиль').slice(0, 60), color, createdAt: Date.now() };
}

/** Registry of profiles: userData/profiles.json. */
class ProfileManager {
  constructor(userDataDir) {
    this.userDataDir = userDataDir;
    this.file = path.join(userDataDir, 'profiles.json');
    this.profilesDir = path.join(userDataDir, 'profiles');
    fs.mkdirSync(this.profilesDir, { recursive: true });
    let data = readJson(this.file, null);
    if (!data || !Array.isArray(data.profiles) || data.profiles.length === 0) {
      const first = makeProfileMeta('Основной');
      data = { activeProfileId: first.id, profiles: [first] };
      atomicWriteJson(this.file, data);
    }
    this.data = data;
    // Ensure every profile has a directory and a profile.json.
    for (const p of this.data.profiles) this._ensureProfileFiles(p);
    if (!this.data.profiles.some((p) => p.id === this.data.activeProfileId)) {
      this.data.activeProfileId = this.data.profiles[0].id;
      this._save();
    }
  }

  _save() { atomicWriteJson(this.file, this.data); }

  _ensureProfileFiles(meta) {
    const dir = this.profileDir(meta.id);
    fs.mkdirSync(dir, { recursive: true });
    const pf = path.join(dir, 'profile.json');
    if (!fs.existsSync(pf)) atomicWriteJson(pf, { ...meta, createdAt: meta.createdAt || Date.now() });
  }

  profileDir(id) { return path.join(this.profilesDir, id); }
  partitionFor(id) { return `persist:profile-${id}`; }
  list() { return clone(this.data.profiles); }
  get(id) { return this.data.profiles.find((p) => p.id === id) || null; }
  get activeId() { return this.data.activeProfileId; }
  get activeMeta() { return this.get(this.data.activeProfileId); }
  /** "Remember my choice" on the account chooser: when true, startup skips the chooser. */
  get rememberChoice() { return this.data.rememberChoice === true; }
  setRemember(v) { this.data.rememberChoice = !!v; this._save(); }

  setActive(id) {
    if (!this.get(id)) throw new Error('Профиль не найден');
    this.data.activeProfileId = id;
    this._save();
  }

  create(name, color) {
    const meta = makeProfileMeta(name, color);
    this.data.profiles.push(meta);
    this._ensureProfileFiles(meta);
    this._save();
    return meta;
  }

  rename(id, name, color) {
    const meta = this.get(id);
    if (!meta) throw new Error('Профиль не найден');
    meta.name = String(name || meta.name).trim().slice(0, 60) || meta.name;
    if (color) meta.color = color;
    const pf = path.join(this.profileDir(id), 'profile.json');
    atomicWriteJson(pf, { ...readJson(pf, {}), ...meta });
    this._save();
    return meta;
  }

  remove(id) {
    if (id === this.data.activeProfileId) throw new Error('Нельзя удалить активный профиль');
    if (this.data.profiles.length <= 1) throw new Error('Нельзя удалить единственный профиль');
    const idx = this.data.profiles.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('Профиль не найден');
    this.data.profiles.splice(idx, 1);
    this._save();
    return id;
  }

  removeProfileData(id) {
    const dir = this.profileDir(id);
    const partitionDir = path.join(this.userDataDir, 'Partitions', `profile-${id}`);
    for (const d of [dir, partitionDir]) {
      try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 }); } catch (_) { /* locked files are removed on next launch */ }
    }
  }
}

/** History with bounded size, JSON persistence and time filtering. */
class HistoryStore extends EventEmitter {
  constructor(file) {
    super();
    this.store = new JsonStore(file, { items: [] }, { autosaveMs: 800 });
    this.store.on('error', () => {});
    this.charLimit = 5000;
  }
  get items() { return this.store.data.items; }
  add({ url, title, favicon }) {
    if (!/^https?:\/\//i.test(url || '')) return null;
    const now = Date.now();
    const items = this.items;
    const last = items[0];
    if (last && last.url === url && now - last.visitedAt < 30000) {
      last.visitedAt = now; last.title = title || last.title; if (favicon) last.favicon = favicon;
      this.store.scheduleSave(); this.emit('changed'); return last;
    }
    // Collapse repeated visits to the same URL: move to top and bump count.
    const existingIdx = items.findIndex((i) => i.url === url);
    let entry;
    if (existingIdx >= 0) {
      entry = items.splice(existingIdx, 1)[0];
      entry.visitedAt = now; entry.title = title || entry.title; if (favicon) entry.favicon = favicon; entry.visitCount = (entry.visitCount || 1) + 1;
    } else {
      entry = { id: uid('h'), url, title: title || url, favicon: favicon || '', visitedAt: now, visitCount: 1 };
    }
    items.unshift(entry);
    if (items.length > this.charLimit) items.length = this.charLimit;
    this.store.scheduleSave();
    this.emit('changed');
    return entry;
  }
  recent(limit = 200) { return this.items.slice(0, limit).map(clone); }
  search(query, limit = 200) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return this.recent(limit);
    return this.items.filter((i) => i.url.toLowerCase().includes(q) || (i.title || '').toLowerCase().includes(q)).slice(0, limit).map(clone);
  }
  remove(id) { const i = this.items.findIndex((x) => x.id === id); if (i >= 0) { this.items.splice(i, 1); this.store.scheduleSave(); this.emit('changed'); return true; } return false; }
  clear(since = 0) {
    const before = this.items.length;
    this.store.data.items = since > 0 ? this.items.filter((i) => i.visitedAt < since) : [];
    this.store.scheduleSave(); this.emit('changed');
    return before - this.items.length;
  }
  flush() { this.store.flush(); }
}

class BookmarkStore extends EventEmitter {
  constructor(file) {
    super();
    this.store = new JsonStore(file, { items: [] }, { autosaveMs: 300 });
    this.store.on('error', () => {});
  }
  get items() { return this.store.data.items; }
  list() { return this.items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map(clone); }
  findByUrl(url) { return this.items.find((b) => b.url === url) || null; }
  add({ url, title, favicon }) {
    if (!/^https?:\/\//i.test(url || '')) throw new Error('Закладка возможна только для http/https');
    const existing = this.findByUrl(url);
    if (existing) { existing.title = title || existing.title; if (favicon) existing.favicon = favicon; this.store.scheduleSave(); this.emit('changed'); return existing; }
    const entry = { id: uid('b'), url, title: title || url, favicon: favicon || '', createdAt: Date.now() };
    this.items.unshift(entry);
    this.store.scheduleSave(); this.emit('changed');
    return entry;
  }
  update(id, patch) {
    const b = this.items.find((x) => x.id === id);
    if (!b) throw new Error('Закладка не найдена');
    if (patch.title !== undefined) b.title = String(patch.title).slice(0, 300);
    if (patch.url !== undefined) { if (!/^https?:\/\//i.test(patch.url)) throw new Error('Некорректный URL'); b.url = patch.url; }
    this.store.scheduleSave(); this.emit('changed'); return b;
  }
  remove(id) { const i = this.items.findIndex((x) => x.id === id); if (i >= 0) { this.items.splice(i, 1); this.store.scheduleSave(); this.emit('changed'); return true; } return false; }
  removeByUrl(url) { return this.remove((this.findByUrl(url) || {}).id); }
  flush() { this.store.flush(); }
}

/** Everything belonging to one persistent profile. */
class ProfileContext extends EventEmitter {
  constructor(userDataDir, meta) {
    super();
    this.userDataDir = userDataDir;
    this.meta = meta;
    this.id = meta.id;
    this.dir = path.join(userDataDir, 'profiles', meta.id);
    for (const d of ['', 'backups', 'filters', 'extensions', 'media', 'media/wallpapers', 'media/sounds', 'media/cursors', 'media/screenshots']) {
      fs.mkdirSync(path.join(this.dir, d), { recursive: true });
    }
    // Required lazily so the pure data stores in this module stay unit-testable outside Electron.
    const { session } = require('electron');
    this.session = session.fromPartition(`persist:profile-${meta.id}`);
    this.settings = new JsonStore(path.join(this.dir, 'settings.json'), DEFAULT_SETTINGS, { autosaveMs: 200 });
    try {
      const savedTiles = this.settings.get('startPage.tiles');
      if (Array.isArray(savedTiles) && savedTiles.length === LEGACY_DEFAULT_TILE_IDS.length
        && savedTiles.every((x, i) => x && x.id === LEGACY_DEFAULT_TILE_IDS[i])) {
        this.settings.set('startPage.tiles', clone(DEFAULT_TILES));
      }
    } catch (_) {}
    this.settings.on('change', (p, v, old) => this.emit('settings-changed', p, v, old));
    this.settings.on('error', (err) => this.emit('error', err));
    this.bookmarks = new BookmarkStore(path.join(this.dir, 'bookmarks.json'));
    this.history = new HistoryStore(path.join(this.dir, 'history.json'));
    this.stats = new JsonStore(path.join(this.dir, 'stats.json'), {
      adblock: { blockedTotal: 0, blockedBySite: {}, cosmeticTotal: 0, today: 0, todayDate: '' }
    }, { autosaveMs: 1000 });
    this.bookmarks.on('changed', () => this.emit('bookmarks-changed'));
    this.history.on('changed', () => this.emit('history-changed'));
  }

  t(key, vars) {
    const { t } = require('./i18n');
    return t(this.language, key, vars);
  }
  get language() { return this.settings.get('language', 'ru'); }
  get lang() { return this.language; }

  /** Filter/search engine summary used by the omnibox. */
  searchConfig() { return this.settings.get('search', {}); }

  recordBlocked(host, count = 1, cosmetic = false) {
    const st = this.stats.data.adblock;
    const today = new Date().toISOString().slice(0, 10);
    if (st.todayDate !== today) { st.todayDate = today; st.today = 0; }
    st.blockedTotal += count;
    st.today += count;
    if (cosmetic) st.cosmeticTotal += count;
    if (host) {
      st.blockedBySite[host] = (st.blockedBySite[host] || 0) + count;
      const keys = Object.keys(st.blockedBySite);
      if (keys.length > 600) {
        // Drop the least-used half to bound stats size.
        keys.sort((a, b) => st.blockedBySite[a] - st.blockedBySite[b]);
        for (const k of keys.slice(0, 300)) delete st.blockedBySite[k];
      }
    }
    this.stats.scheduleSave();
    this.emit('stats-changed');
  }

  flush() {
    try { this.settings.save(); } catch (_) {}
    try { this.stats.save(); } catch (_) {}
    try { this.bookmarks.flush(); } catch (_) {}
    try { this.history.flush(); } catch (_) {}
    try { this.emit('flush'); } catch (_) {}
  }
}

module.exports = { ProfileManager, ProfileContext, HistoryStore, BookmarkStore, makeProfileMeta, uid };
