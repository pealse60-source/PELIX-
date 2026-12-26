/* PELIX — shared new tab rail model (new tab renderer + settings editor): button registry, zones, defaults, sizes. */
(function () {
  'use strict';
  // Main zone holds the primary destination buttons; foot zone is pinned to the bottom of the rail.
  const MAIN = ['newtab', 'history', 'bookmarks', 'downloads', 'passwords'];
  const FOOT = ['settings', 'more'];
  const DEFAULT_MAIN = ['newtab', 'history', 'bookmarks', 'downloads', 'passwords'];
  const DEFAULT_FOOT = ['settings', 'more'];
  const LAYOUT_VERSION = 1;
  const MIN_SIZE = 32;
  const MAX_SIZE = 64;
  const DEFAULT_SIZE = 44;
  const FREE_MIN_SCALE = 0.4;
  const FREE_MAX_SCALE = 3;
  const FREE_MAX_OFFSET = 4000;
  const FREE_MAX_KEYS = 200;
  const FREE_KEY_RE = /^(top|clock|greet|date|weekday|weather|eye|wordmark|search|music|tile-add|tile:[A-Za-z0-9_-]{1,64})$/;
  const ALL = MAIN.concat(FOOT);
  const ICON = {
    newtab: 'home', history: 'history', bookmarks: 'bookmark', downloads: 'download',
    passwords: 'key', settings: 'settings', more: 'more'
  };
  const LABEL = {
    newtab: 'nav.newtab', history: 'nav.history', bookmarks: 'nav.bookmarks', downloads: 'nav.downloads',
    passwords: 'nav.passwords', settings: 'nav.settings', more: 'newtab.more'
  };

  function clampSize(value, fallback = DEFAULT_SIZE) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(n)));
  }
  function zoneOf(id) {
    if (MAIN.includes(id)) return 'main';
    if (FOOT.includes(id)) return 'foot';
    return '';
  }
  function keyFor(id) { return LABEL[id] || ''; }
  function sanitizeList(raw, allowed, fallback) {
    if (!Array.isArray(raw)) return fallback.slice();
    const out = [];
    for (const v of raw) {
      const id = String(v === undefined || v === null ? '' : v);
      if (allowed.includes(id) && !out.includes(id)) out.push(id);
    }
    return out;
  }
  function sanitizeSizes(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const id of ALL) {
      const v = raw[id];
      if (v === undefined || v === null || v === '') continue;
      const n = Number(v);
      if (!Number.isFinite(n)) continue;
      out[id] = clampSize(n);
    }
    return out;
  }
  function sanitizeFreeEntry(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const nx = Number(raw.x), ny = Number(raw.y), ns = raw.s === undefined ? 1 : Number(raw.s);
    const x = Number.isFinite(nx) ? Math.max(-FREE_MAX_OFFSET, Math.min(FREE_MAX_OFFSET, Math.round(nx))) : 0;
    const y = Number.isFinite(ny) ? Math.max(-FREE_MAX_OFFSET, Math.min(FREE_MAX_OFFSET, Math.round(ny))) : 0;
    const s = Number.isFinite(ns) ? Math.round(Math.max(FREE_MIN_SCALE, Math.min(FREE_MAX_SCALE, ns)) * 100) / 100 : 1;
    if (x === 0 && y === 0 && s === 1) return null;
    return { x, y, s };
  }
  function sanitizeFree(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    let count = 0;
    for (const key of Object.keys(raw)) {
      if (count >= FREE_MAX_KEYS) break;
      if (!FREE_KEY_RE.test(key)) continue;
      const entry = sanitizeFreeEntry(raw[key]);
      if (!entry) continue;
      out[key] = entry;
      count++;
    }
    return out;
  }
  /** Normalize a raw settings.layout object into { main, foot, sizes, size, free, version }. */
  function normalize(layout) {
    const l = layout && typeof layout === 'object' ? layout : {};
    // Any known button can live in either zone (dragged across); main wins on conflicts so ids stay unique.
    const main = sanitizeList(l.newtabMain, ALL, DEFAULT_MAIN);
    const foot = sanitizeList(l.newtabFoot, ALL, DEFAULT_FOOT).filter((id) => !main.includes(id));
    return {
      main,
      foot,
      sizes: sanitizeSizes(l.newtabSizes),
      size: clampSize(l.newtabSize, DEFAULT_SIZE),
      free: sanitizeFree(l.newtabFree),
      version: LAYOUT_VERSION
    };
  }
  /** Effective size of one rail button inside a normalized layout. */
  function sizeOf(layout, id) {
    const n = layout && layout.sizes && Array.isArray(layout.main) && Array.isArray(layout.foot) ? layout : normalize(layout);
    return n.sizes[id] !== undefined ? n.sizes[id] : n.size;
  }
  function isHidden(layout, id) {
    const n = layout && Array.isArray(layout.main) && Array.isArray(layout.foot) ? layout : normalize(layout);
    return !n.main.includes(id) && !n.foot.includes(id);
  }

  window.PGNewtab = {
    MAIN, FOOT, ALL, DEFAULT_MAIN, DEFAULT_FOOT, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE, LAYOUT_VERSION, ICON, LABEL,
    FREE_MIN_SCALE, FREE_MAX_SCALE, FREE_MAX_OFFSET, FREE_KEY_RE,
    clampSize, zoneOf, keyFor, sanitizeList, sanitizeSizes, sanitizeFreeEntry, sanitizeFree, normalize, sizeOf, isHidden
  };
})();
