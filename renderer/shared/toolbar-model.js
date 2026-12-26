/* PELIX — shared toolbar model (chrome renderer + settings editor): button registry, zones, defaults, sizes. */
(function () {
  'use strict';
  const LEFT = ['back', 'forward', 'reload', 'home'];
  const RIGHT = [
    'sidebar', 'music', 'game', 'screenshot', 'downloads', 'extensions',
    'monitor', 'history', 'bookmarks', 'passwords', 'translate', 'split', 'menu', 'perf'
  ];
  const DEFAULT_LEFT = ['back', 'forward', 'reload', 'home'];
  const DEFAULT_RIGHT = ['sidebar', 'music', 'game', 'screenshot', 'downloads', 'extensions', 'monitor', 'menu', 'perf'];
  const LAYOUT_VERSION = 2;
  const MIN_SIZE = 24;
  const MAX_SIZE = 48;
  const DEFAULT_SIZE = 32;
  const ALL = LEFT.concat(RIGHT);
  const ICON = {
    back: 'back', forward: 'forward', reload: 'reload', home: 'home',
    sidebar: 'sidebar', music: 'music', game: 'game', screenshot: 'camera', downloads: 'download', extensions: 'puzzle',
    monitor: 'activity', history: 'history', bookmarks: 'bookmark', passwords: 'key', translate: 'translate', split: 'layers',
    menu: 'menu', perf: 'cpu'
  };

  function clampSize(value, fallback = DEFAULT_SIZE) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(n)));
  }
  function zoneOf(id) {
    if (LEFT.includes(id)) return 'left';
    if (RIGHT.includes(id)) return 'right';
    return '';
  }
  function keyFor(id) { return id === 'perf' ? 'toolbar.perf' : `toolbar.${id}`; }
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
  /** Normalize a raw settings.layout object into { left, right, sizes, size, version }. */
  function normalize(layout) {
    const l = layout && typeof layout === 'object' ? layout : {};
    let rightRaw = l.toolbarItems;
    if (!(Number(l.toolbarLayoutVersion) >= LAYOUT_VERSION)) {
      const legacy = Array.isArray(rightRaw) ? rightRaw.slice() : DEFAULT_RIGHT.slice();
      if (!legacy.includes('perf')) legacy.push('perf');
      rightRaw = legacy;
    }
    return {
      left: sanitizeList(l.toolbarLeft, LEFT, DEFAULT_LEFT),
      right: sanitizeList(rightRaw, RIGHT, DEFAULT_RIGHT),
      sizes: sanitizeSizes(l.toolbarSizes),
      size: clampSize(l.toolbarSize, DEFAULT_SIZE),
      version: LAYOUT_VERSION
    };
  }
  /** Effective size of one button inside a normalized layout. */
  function sizeOf(layout, id) {
    const n = layout && layout.sizes ? layout : normalize(layout);
    return n.sizes[id] !== undefined ? n.sizes[id] : n.size;
  }
  function isHidden(layout, id) { return !layout.left.includes(id) && !layout.right.includes(id); }

  window.PGToolbar = {
    LEFT, RIGHT, ALL, DEFAULT_LEFT, DEFAULT_RIGHT, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE, LAYOUT_VERSION, ICON,
    clampSize, zoneOf, keyFor, sanitizeList, sanitizeSizes, normalize, sizeOf, isHidden
  };
})();
