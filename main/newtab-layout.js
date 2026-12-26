'use strict';
// New tab rail layout: which buttons are shown in the main and foot zones of the left rail, their order and size.
// The same registry is mirrored in renderer/shared/newtab-model.js; this module is the main-process gatekeeper
// for every persisted change (IPC payloads are sanitized and clamped here).

const MAIN_IDS = ['newtab', 'history', 'bookmarks', 'downloads', 'passwords'];
const FOOT_IDS = ['settings', 'more'];
const DEFAULT_MAIN = MAIN_IDS.slice();
const DEFAULT_FOOT = FOOT_IDS.slice();
const LAYOUT_VERSION = 1;
const MIN_SIZE = 32;
const MAX_SIZE = 64;
const DEFAULT_SIZE = 44;
const ALL_IDS = MAIN_IDS.concat(FOOT_IDS);
const FREE_MIN_SCALE = 0.4;
const FREE_MAX_SCALE = 3;
const FREE_MAX_OFFSET = 4000;
const FREE_MAX_KEYS = 200;
// Group keys move and scale a whole block at once: every start-page tile, and the clock/weather panel.
const GROUP_KEYS = ['tiles', 'panel'];
const FREE_KEY_RE = /^(top|clock|greet|date|weekday|weather|eye|wordmark|search|music|tile-add|tiles|panel|tile:[A-Za-z0-9_-]{1,64})$/;
// Start-page appearance: silhouettes of tiles/clock panel, global scale values and block visibility.
const SHAPES = ['cut', 'round', 'square', 'pill'];
const TILE_SIZES = ['s', 'm', 'l'];
const TILE_SCALE_MIN = 70;
const TILE_SCALE_MAX = 140;
const PANEL_SCALE_MIN = 80;
const PANEL_SCALE_MAX = 140;
const APPEARANCE_KEYS = ['tileShape', 'tileSize', 'panelShape', 'panelSize', 'showAddTile', 'showBanner', 'showSearch', 'showMusic', 'showTop'];
const APPEARANCE_PATHS = {
  tileShape: 'startPage.tileShape', tileSize: 'startPage.tileSize',
  panelShape: 'startPage.panelShape', panelSize: 'startPage.panelSize',
  showAddTile: 'startPage.showAddTile', showBanner: 'startPage.showBanner', showSearch: 'startPage.showSearch',
  showMusic: 'startPage.showMusic', showTop: 'startPage.showTop'
};

function clampRange(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}
function clampTileScale(v, fallback = 100) { return clampRange(v, TILE_SCALE_MIN, TILE_SCALE_MAX, fallback); }
function clampPanelScale(v, fallback = 100) { return clampRange(v, PANEL_SCALE_MIN, PANEL_SCALE_MAX, fallback); }
function sanitizeShape(v, fallback = 'cut') { return SHAPES.indexOf(v) >= 0 ? v : fallback; }
function nextShape(cur, dir = 1) {
  const i = SHAPES.indexOf(cur);
  const base = i >= 0 ? i : 0;
  const len = SHAPES.length;
  return SHAPES[(((base + (dir >= 0 ? 1 : -1)) % len) + len) % len];
}
function nextTileSize(cur, dir = 1) {
  const i = TILE_SIZES.indexOf(cur);
  const base = i >= 0 ? i : 1;
  const len = TILE_SIZES.length;
  return TILE_SIZES[(((base + (dir >= 0 ? 1 : -1)) % len) + len) % len];
}
/** Normalize any raw appearance object into the full set (defaults: cut/100%, every block visible). */
function sanitizeAppearance(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    tileShape: sanitizeShape(r.tileShape, 'cut'),
    tileSize: clampTileScale(r.tileSize, 100),
    panelShape: sanitizeShape(r.panelShape, 'cut'),
    panelSize: clampPanelScale(r.panelSize, 100),
    showAddTile: r.showAddTile !== false,
    showBanner: r.showBanner !== false,
    showSearch: r.showSearch !== false,
    showMusic: r.showMusic !== false,
    showTop: r.showTop !== false
  };
}
const DEFAULT_APPEARANCE = sanitizeAppearance({});

function readAppearance(settings) {
  const raw = {};
  for (const key of APPEARANCE_KEYS) raw[key] = settings.get(APPEARANCE_PATHS[key]);
  return sanitizeAppearance(raw);
}

/** Apply a partial appearance patch { tileShape?, tileSize?, panelShape?, panelSize?, show*?, reset? }. */
function saveAppearance(ctx, payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const cur = readAppearance(ctx.settings);
  const next = p.reset === true ? Object.assign({}, DEFAULT_APPEARANCE) : sanitizeAppearance(Object.assign({}, cur, p));
  const s = ctx.settings;
  for (const key of APPEARANCE_KEYS) {
    if (cur[key] !== next[key]) s.set(APPEARANCE_PATHS[key], next[key], { immediate: true });
  }
  return next;
}

/** Clamp free-layout values: integer pixel offsets and a uniform scale 0.4..3. */
function sanitizeFreeEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const nx = Number(raw.x), ny = Number(raw.y), ns = raw.s === undefined ? 1 : Number(raw.s);
  const x = Number.isFinite(nx) ? Math.max(-FREE_MAX_OFFSET, Math.min(FREE_MAX_OFFSET, Math.round(nx))) : 0;
  const y = Number.isFinite(ny) ? Math.max(-FREE_MAX_OFFSET, Math.min(FREE_MAX_OFFSET, Math.round(ny))) : 0;
  const s = Number.isFinite(ns) ? Math.round(Math.max(FREE_MIN_SCALE, Math.min(FREE_MAX_SCALE, ns)) * 100) / 100 : 1;
  if (x === 0 && y === 0 && s === 1) return null;
  return { x, y, s };
}

/** Free-form new tab layout: map of object id -> { x, y, s }. Unknown ids and defaults are dropped. */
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

function clampSize(value, fallback = DEFAULT_SIZE) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(n)));
}

/** Keep only known ids of the given zone, drop duplicates; non-arrays fall back to defaults. */
function sanitizeList(raw, allowed, fallback) {
  if (!Array.isArray(raw)) return (fallback || []).slice();
  const out = [];
  for (const v of raw) {
    const id = String(v === undefined || v === null ? '' : v);
    if (allowed.includes(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Sizes map: only known ids, finite numbers clamped to 32..64 px. */
function sanitizeSizes(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const id of ALL_IDS) {
    const v = raw[id];
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n)) continue;
    out[id] = clampSize(n);
  }
  return out;
}

function normalizeLayout(layout) {
  const l = layout && typeof layout === 'object' ? layout : {};
  // Any known button can live in either zone; main wins on conflicts so ids stay unique across the rail.
  const main = sanitizeList(l.newtabMain, ALL_IDS, DEFAULT_MAIN);
  const foot = sanitizeList(l.newtabFoot, ALL_IDS, DEFAULT_FOOT).filter((id) => !main.includes(id));
  return {
    main,
    foot,
    sizes: sanitizeSizes(l.newtabSizes),
    size: clampSize(l.newtabSize, DEFAULT_SIZE),
    free: sanitizeFree(l.newtabFree),
    version: LAYOUT_VERSION
  };
}

function readLayout(settings) {
  return normalizeLayout({
    newtabMain: settings.get('layout.newtabMain', undefined),
    newtabFoot: settings.get('layout.newtabFoot', undefined),
    newtabSizes: settings.get('layout.newtabSizes', undefined),
    newtabSize: settings.get('layout.newtabSize', undefined),
    newtabFree: settings.get('layout.newtabFree', undefined),
    newtabLayoutVersion: settings.get('layout.newtabLayoutVersion', undefined)
  });
}

/**
 * Apply a partial layout patch { main?, foot?, sizes?, size?, reset? }.
 * Returns the normalized layout that is now stored. Only changed keys are written to the settings store.
 */
function saveLayout(ctx, payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const cur = readLayout(ctx.settings);
  let next;
  if (p.reset === true) {
    next = { main: DEFAULT_MAIN.slice(), foot: DEFAULT_FOOT.slice(), sizes: {}, size: DEFAULT_SIZE, free: {} };
  } else {
    let main = p.main !== undefined ? sanitizeList(p.main, ALL_IDS, cur.main) : cur.main.slice();
    let foot = p.foot !== undefined ? sanitizeList(p.foot, ALL_IDS, cur.foot) : cur.foot.slice();
    // Moving a button between zones: whichever zone was patched last claims the id, keeping both lists disjoint.
    if (p.main !== undefined) foot = foot.filter((id) => !main.includes(id));
    else if (p.foot !== undefined) main = main.filter((id) => !foot.includes(id));
    next = {
      main,
      foot,
      sizes: p.sizes !== undefined ? sanitizeSizes(p.sizes) : cur.sizes,
      size: p.size !== undefined ? clampSize(p.size, cur.size) : cur.size,
      free: p.free !== undefined ? sanitizeFree(p.free) : cur.free
    };
  }
  next.version = LAYOUT_VERSION;
  const s = ctx.settings;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const curVersion = Number(s.get('layout.newtabLayoutVersion', 0)) || 0;
  if (!same(cur.main, next.main)) s.set('layout.newtabMain', next.main, { immediate: true });
  if (!same(cur.foot, next.foot)) s.set('layout.newtabFoot', next.foot, { immediate: true });
  if (!same(cur.sizes, next.sizes)) s.set('layout.newtabSizes', next.sizes, { immediate: true });
  if (cur.size !== next.size) s.set('layout.newtabSize', next.size, { immediate: true });
  if (!same(cur.free, next.free)) s.set('layout.newtabFree', next.free, { immediate: true });
  if (curVersion !== LAYOUT_VERSION) s.set('layout.newtabLayoutVersion', LAYOUT_VERSION, { immediate: true });
  return next;
}

function resetLayout(ctx) {
  return saveLayout(ctx, { reset: true });
}

module.exports = {
  MAIN_IDS, FOOT_IDS, ALL_IDS, DEFAULT_MAIN, DEFAULT_FOOT, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE, LAYOUT_VERSION,
  FREE_MIN_SCALE, FREE_MAX_SCALE, FREE_MAX_OFFSET, FREE_MAX_KEYS, FREE_KEY_RE, GROUP_KEYS,
  SHAPES, TILE_SIZES, TILE_SCALE_MIN, TILE_SCALE_MAX, PANEL_SCALE_MIN, PANEL_SCALE_MAX, APPEARANCE_KEYS, APPEARANCE_PATHS, DEFAULT_APPEARANCE,
  clampRange, clampTileScale, clampPanelScale, sanitizeShape, nextShape, nextTileSize, sanitizeAppearance, readAppearance, saveAppearance,
  clampSize, sanitizeList, sanitizeSizes, sanitizeFreeEntry, sanitizeFree, normalizeLayout, readLayout, saveLayout, resetLayout
};
