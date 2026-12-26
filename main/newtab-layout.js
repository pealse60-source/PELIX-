'use strict';
// New tab rail layout: which buttons are shown in the main and foot zones of the left rail, their order and size.
// The same registry is mirrored in renderer/shared/newtab-model.js; this module is the main-process gatekeeper
// for every persisted change (IPC payloads are sanitized and clamped here).

const MAIN_IDS = ['newtab', 'history', 'bookmarks', 'downloads', 'monitor', 'passwords'];
const FOOT_IDS = ['settings', 'more'];
const DEFAULT_MAIN = MAIN_IDS.slice();
const DEFAULT_FOOT = FOOT_IDS.slice();
const LAYOUT_VERSION = 1;
const MIN_SIZE = 32;
const MAX_SIZE = 64;
const DEFAULT_SIZE = 44;
const ALL_IDS = MAIN_IDS.concat(FOOT_IDS);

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
    version: LAYOUT_VERSION
  };
}

function readLayout(settings) {
  return normalizeLayout({
    newtabMain: settings.get('layout.newtabMain', undefined),
    newtabFoot: settings.get('layout.newtabFoot', undefined),
    newtabSizes: settings.get('layout.newtabSizes', undefined),
    newtabSize: settings.get('layout.newtabSize', undefined),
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
    next = { main: DEFAULT_MAIN.slice(), foot: DEFAULT_FOOT.slice(), sizes: {}, size: DEFAULT_SIZE };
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
      size: p.size !== undefined ? clampSize(p.size, cur.size) : cur.size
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
  if (curVersion !== LAYOUT_VERSION) s.set('layout.newtabLayoutVersion', LAYOUT_VERSION, { immediate: true });
  return next;
}

function resetLayout(ctx) {
  return saveLayout(ctx, { reset: true });
}

module.exports = {
  MAIN_IDS, FOOT_IDS, ALL_IDS, DEFAULT_MAIN, DEFAULT_FOOT, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE, LAYOUT_VERSION,
  clampSize, sanitizeList, sanitizeSizes, normalizeLayout, readLayout, saveLayout, resetLayout
};
