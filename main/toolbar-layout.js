'use strict';
// Toolbar layout: which buttons are shown on the left/right of the address bar, their order and per-button size.
// The same registry is mirrored in renderer/shared/toolbar-model.js; this module is the main-process gatekeeper
// for every persisted change (IPC payloads are sanitized and clamped here).

const LEFT_IDS = ['back', 'forward', 'reload', 'home'];
const RIGHT_IDS = [
  'sidebar', 'music', 'game', 'screenshot', 'downloads', 'extensions',
  'monitor', 'history', 'bookmarks', 'passwords', 'translate', 'split', 'menu', 'perf'
];
const DEFAULT_LEFT = LEFT_IDS.slice();
const DEFAULT_RIGHT = ['sidebar', 'music', 'game', 'screenshot', 'downloads', 'extensions', 'monitor', 'menu', 'perf'];
// Version 1 layouts stored before the performance chip was a regular toolbar item (it was always shown last).
const LAYOUT_VERSION = 2;
const MIN_SIZE = 24;
const MAX_SIZE = 48;
const DEFAULT_SIZE = 32;
const ALL_IDS = LEFT_IDS.concat(RIGHT_IDS);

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

/** Sizes map: only known ids, finite numbers clamped to 24..48 px. */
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
  let rightRaw = l.toolbarItems;
  if (!(Number(l.toolbarLayoutVersion) >= LAYOUT_VERSION)) {
    const legacy = Array.isArray(rightRaw) ? rightRaw.slice() : DEFAULT_RIGHT.slice();
    if (!legacy.includes('perf')) legacy.push('perf');
    rightRaw = legacy;
  }
  return {
    left: sanitizeList(l.toolbarLeft, LEFT_IDS, DEFAULT_LEFT),
    right: sanitizeList(rightRaw, RIGHT_IDS, DEFAULT_RIGHT),
    sizes: sanitizeSizes(l.toolbarSizes),
    size: clampSize(l.toolbarSize, DEFAULT_SIZE),
    version: LAYOUT_VERSION
  };
}

function readLayout(settings) {
  return normalizeLayout({
    toolbarLeft: settings.get('layout.toolbarLeft', undefined),
    toolbarItems: settings.get('layout.toolbarItems', undefined),
    toolbarSizes: settings.get('layout.toolbarSizes', undefined),
    toolbarSize: settings.get('layout.toolbarSize', undefined),
    toolbarLayoutVersion: settings.get('layout.toolbarLayoutVersion', undefined)
  });
}

/**
 * Apply a partial layout patch { left?, right?, sizes?, size?, reset? }.
 * Returns the normalized layout that is now stored. Only changed keys are written to the settings store.
 */
function saveLayout(ctx, payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const cur = readLayout(ctx.settings);
  const next = p.reset === true
    ? { left: DEFAULT_LEFT.slice(), right: DEFAULT_RIGHT.slice(), sizes: {}, size: DEFAULT_SIZE }
    : {
        left: p.left !== undefined ? sanitizeList(p.left, LEFT_IDS, cur.left) : cur.left,
        right: p.right !== undefined ? sanitizeList(p.right, RIGHT_IDS, cur.right) : cur.right,
        sizes: p.sizes !== undefined ? sanitizeSizes(p.sizes) : cur.sizes,
        size: p.size !== undefined ? clampSize(p.size, cur.size) : cur.size
      };
  const s = ctx.settings;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const curVersion = Number(s.get('layout.toolbarLayoutVersion', 0)) || 0;
  if (!same(cur.left, next.left)) s.set('layout.toolbarLeft', next.left, { immediate: true });
  if (!same(cur.right, next.right)) s.set('layout.toolbarItems', next.right, { immediate: true });
  if (!same(cur.sizes, next.sizes)) s.set('layout.toolbarSizes', next.sizes, { immediate: true });
  if (cur.size !== next.size) s.set('layout.toolbarSize', next.size, { immediate: true });
  if (curVersion !== LAYOUT_VERSION) s.set('layout.toolbarLayoutVersion', LAYOUT_VERSION, { immediate: true });
  return next;
}

function resetLayout(ctx) {
  return saveLayout(ctx, { reset: true });
}

module.exports = {
  LEFT_IDS, RIGHT_IDS, ALL_IDS, DEFAULT_LEFT, DEFAULT_RIGHT, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE, LAYOUT_VERSION,
  clampSize, sanitizeList, sanitizeSizes, normalizeLayout, readLayout, saveLayout, resetLayout
};
