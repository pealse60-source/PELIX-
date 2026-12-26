/* PELIX — shared new tab rail model (new tab renderer + settings editor): button registry, zones, defaults, sizes. */
(function () {
  'use strict';
  // Main zone holds the primary destination buttons; foot zone is pinned to the bottom of the rail.
  const MAIN = ['newtab', 'history', 'bookmarks', 'downloads', 'monitor', 'passwords'];
  const FOOT = ['settings', 'more'];
  const DEFAULT_MAIN = ['newtab', 'history', 'bookmarks', 'downloads', 'monitor', 'passwords'];
  const DEFAULT_FOOT = ['settings', 'more'];
  const LAYOUT_VERSION = 1;
  const MIN_SIZE = 32;
  const MAX_SIZE = 64;
  const DEFAULT_SIZE = 44;
  const ALL = MAIN.concat(FOOT);
  const ICON = {
    newtab: 'home', history: 'history', bookmarks: 'bookmark', downloads: 'download',
    monitor: 'activity', passwords: 'key', settings: 'settings', more: 'more'
  };
  const LABEL = {
    newtab: 'nav.newtab', history: 'nav.history', bookmarks: 'nav.bookmarks', downloads: 'nav.downloads',
    monitor: 'nav.monitor', passwords: 'nav.passwords', settings: 'nav.settings', more: 'newtab.more'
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
  /** Normalize a raw settings.layout object into { main, foot, sizes, size, version }. */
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
    clampSize, zoneOf, keyFor, sanitizeList, sanitizeSizes, normalize, sizeOf, isHidden
  };
})();
