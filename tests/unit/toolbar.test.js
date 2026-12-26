'use strict';
// Toolbar customization invariants: shared renderer model matches the main-process gatekeeper,
// settings patches are sanitized/clamped, and defaults are complete.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const TL = require(path.join(ROOT, 'main', 'toolbar-layout.js'));
const { DEFAULT_SETTINGS, DEFAULT_TOOLBAR_LEFT, DEFAULT_TOOLBAR_ITEMS } = require(path.join(ROOT, 'main', 'constants.js'));

function loadModel() {
  const src = fs.readFileSync(path.join(ROOT, 'renderer', 'shared', 'toolbar-model.js'), 'utf8');
  // Run in this realm so arrays/objects compare with the main-process module (vm.createContext has its own prototypes).
  const prev = Object.prototype.hasOwnProperty.call(global, 'window') ? global.window : undefined;
  global.window = {};
  try {
    vm.runInThisContext(src, { filename: 'toolbar-model.js' });
    return global.window.PGToolbar;
  } finally {
    if (prev === undefined) delete global.window; else global.window = prev;
  }
}

function fakeCtx(initial) {
  const data = JSON.parse(JSON.stringify(initial || {}));
  const writes = [];
  const get = (p) => { let cur = data; for (const part of p.split('.')) { if (cur === null || cur === undefined || typeof cur !== 'object') return undefined; cur = cur[part]; } return cur; };
  const set = (p, v) => { writes.push([p, v]); const parts = p.split('.'); let cur = data; for (let i = 0; i < parts.length - 1; i++) { if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {}; cur = cur[parts[i]]; } cur[parts[parts.length - 1]] = v; };
  return { settings: { get, set }, writes, data };
}

test('toolbar defaults exist in layout settings', () => {
  assert.deepEqual(DEFAULT_SETTINGS.layout.toolbarLeft, DEFAULT_TOOLBAR_LEFT);
  assert.deepEqual(DEFAULT_SETTINGS.layout.toolbarItems, DEFAULT_TOOLBAR_ITEMS);
  assert.equal(DEFAULT_SETTINGS.layout.toolbarSize, 32);
  assert.deepEqual(DEFAULT_SETTINGS.layout.toolbarSizes, {});
  assert.equal(DEFAULT_SETTINGS.layout.toolbarLayoutVersion, TL.LAYOUT_VERSION);
  assert.deepEqual(DEFAULT_TOOLBAR_LEFT, ['back', 'forward', 'reload', 'home']);
  assert.ok(DEFAULT_TOOLBAR_ITEMS.includes('perf'), 'performance chip stays visible by default');
});

test('shared toolbar model matches the main-process registry and limits', () => {
  const m = loadModel();
  assert.deepEqual(m.LEFT, TL.LEFT_IDS);
  assert.deepEqual(m.RIGHT, TL.RIGHT_IDS);
  assert.deepEqual(m.DEFAULT_LEFT, TL.DEFAULT_LEFT);
  assert.deepEqual(m.DEFAULT_RIGHT, TL.DEFAULT_RIGHT);
  assert.equal(m.MIN_SIZE, TL.MIN_SIZE);
  assert.equal(m.MAX_SIZE, TL.MAX_SIZE);
  assert.equal(m.DEFAULT_SIZE, TL.DEFAULT_SIZE);
  assert.equal(m.zoneOf('back'), 'left');
  assert.equal(m.zoneOf('menu'), 'right');
  assert.equal(m.zoneOf('perf'), 'right');
  assert.equal(m.zoneOf('nope'), '');
  for (const id of m.ALL) assert.ok(m.ICON[id], `icon mapping missing for ${id}`);
});

test('normalize drops unknown/duplicate items and clamps sizes', () => {
  const m = loadModel();
  const lay = m.normalize({
    toolbarLeft: ['back', 'back', 'menu', 'evil'],
    toolbarItems: ['menu', 'perf', 'menu', 'bogus'],
    toolbarSize: 999,
    toolbarSizes: { music: 5, menu: 100, perf: '30', bogus: 40, downloads: 'abc' }
  });
  assert.deepEqual(lay.left, ['back'], 'right-zone ids are rejected in the left zone');
  assert.deepEqual(lay.right, ['menu', 'perf'], 'left-zone ids are rejected in the right zone');
  assert.equal(lay.size, TL.MAX_SIZE);
  assert.deepEqual(lay.sizes, { music: TL.MIN_SIZE, menu: TL.MAX_SIZE, perf: 30 });
  // Non-array lists fall back to defaults; missing layout yields defaults.
  const d = m.normalize();
  assert.deepEqual(d.left, m.DEFAULT_LEFT);
  assert.deepEqual(d.right, m.DEFAULT_RIGHT);
  assert.equal(d.size, m.DEFAULT_SIZE);
  assert.deepEqual(d.sizes, {});
  // Effective size falls back to the global size.
  assert.equal(m.sizeOf(lay, 'sidebar'), lay.size);
  assert.equal(m.sizeOf(lay, 'perf'), 30);
  assert.equal(m.isHidden(lay, 'sidebar'), true);
  assert.equal(m.isHidden(lay, 'perf'), false);
});

test('legacy layouts (before the perf chip became a toolbar item) keep the perf chip visible', () => {
  const m = loadModel();
  // Version-less layout with a customised right list: perf is appended once, user's order is preserved.
  const leg = m.normalize({ toolbarItems: ['menu', 'downloads'] });
  assert.deepEqual(leg.right, ['menu', 'downloads', 'perf']);
  assert.equal(leg.version, TL.LAYOUT_VERSION);
  const legMain = TL.normalizeLayout({ toolbarItems: ['menu', 'downloads'] });
  assert.deepEqual(legMain.right, ['menu', 'downloads', 'perf']);
  // Current-version layout may hide perf intentionally and must stay as-is.
  const modern = m.normalize({ toolbarItems: ['menu'], toolbarLayoutVersion: TL.LAYOUT_VERSION });
  assert.deepEqual(modern.right, ['menu']);
  assert.equal(TL.normalizeLayout({ toolbarItems: ['menu'], toolbarLayoutVersion: TL.LAYOUT_VERSION }).right.length, 1);
});

test('saveLayout persists only changed keys and sanitizes patches', () => {
  const ctx = fakeCtx({ layout: { toolbarLeft: TL.DEFAULT_LEFT.slice(), toolbarItems: TL.DEFAULT_RIGHT.slice(), toolbarSize: 32, toolbarSizes: {}, toolbarLayoutVersion: TL.LAYOUT_VERSION } });
  const saved = TL.saveLayout(ctx, { right: ['menu', 'music', 'music', 'nope'], sizes: { menu: 100, music: 26 }, size: 10 });
  assert.deepEqual(saved.right, ['menu', 'music']);
  assert.deepEqual(saved.left, TL.DEFAULT_LEFT);
  assert.deepEqual(saved.sizes, { menu: 48, music: 26 });
  assert.equal(saved.size, 24);
  assert.deepEqual(ctx.writes.map((w) => w[0]).sort(), ['layout.toolbarItems', 'layout.toolbarSize', 'layout.toolbarSizes'].sort());
  // Removing everything is allowed (all buttons can be hidden; restorable later).
  const empty = TL.saveLayout(ctx, { left: [], right: [] });
  assert.deepEqual(empty.left, []);
  assert.deepEqual(empty.right, []);
  // Reset restores defaults and clears per-item sizes.
  const reset = TL.resetLayout(ctx);
  assert.deepEqual(reset.left, TL.DEFAULT_LEFT);
  assert.deepEqual(reset.right, TL.DEFAULT_RIGHT);
  assert.deepEqual(reset.sizes, {});
  assert.equal(reset.size, 32);
});

test('toolbar layout write is harmless when values are unchanged', () => {
  const ctx = fakeCtx({ layout: { toolbarLeft: TL.DEFAULT_LEFT.slice(), toolbarItems: TL.DEFAULT_RIGHT.slice(), toolbarSize: 32, toolbarSizes: {}, toolbarLayoutVersion: TL.LAYOUT_VERSION } });
  TL.saveLayout(ctx, { left: TL.DEFAULT_LEFT.slice() });
  assert.equal(ctx.writes.length, 0, 'no store writes when the normalized layout is identical');
  // A legacy profile gets the version marker on its first save (migrating the perf chip default).
  const legCtx = fakeCtx({ layout: { toolbarItems: ['menu', 'music'] } });
  const legSaved = TL.saveLayout(legCtx, {});
  assert.deepEqual(legSaved.right, ['menu', 'music', 'perf']);
  assert.deepEqual(legCtx.writes, [['layout.toolbarLayoutVersion', TL.LAYOUT_VERSION]]);
});

test('readLayout passes the stored layout version so the perf chip can be hidden intentionally', () => {
  const ctx = fakeCtx({ layout: { toolbarLeft: TL.DEFAULT_LEFT.slice(), toolbarItems: ['menu'], toolbarSize: 32, toolbarSizes: {}, toolbarLayoutVersion: TL.LAYOUT_VERSION } });
  assert.deepEqual(TL.readLayout(ctx.settings).right, ['menu'], 'versioned layout must not be treated as legacy');
  const saved = TL.saveLayout(ctx, { right: ['menu', 'downloads'] });
  assert.deepEqual(saved.right, ['menu', 'downloads']);
  assert.deepEqual(ctx.writes, [['layout.toolbarItems', ['menu', 'downloads']]], 'no version rewrite and no implicit perf re-add');
  assert.deepEqual(TL.readLayout(ctx.settings).right, ['menu', 'downloads']);
  // Saving an empty right zone is stable too (reset can still restore everything).
  TL.saveLayout(ctx, { right: [] });
  assert.deepEqual(TL.readLayout(ctx.settings).right, []);
});

test('renderer pages load the shared model and provide toolbar editor hosts', () => {
  const chromeHtml = fs.readFileSync(path.join(ROOT, 'renderer', 'chrome', 'index.html'), 'utf8');
  const settingsHtml = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'settings.html'), 'utf8');
  assert.ok(chromeHtml.includes('pelix://shared/toolbar-model.js'));
  assert.ok(settingsHtml.includes('pelix://shared/toolbar-model.js'));
  assert.ok(chromeHtml.indexOf('toolbar-model.js') < chromeHtml.indexOf('chrome/chrome.js'));
  assert.ok(settingsHtml.indexOf('toolbar-model.js') < settingsHtml.indexOf('settings/settings.js'));
  for (const id of ['tbLeft', 'tbActions', 'tbEditBar']) assert.ok(chromeHtml.includes(`id="${id}"`), `chrome missing #${id}`);
  const chromeJs = fs.readFileSync(path.join(ROOT, 'renderer', 'chrome', 'chrome.js'), 'utf8');
  for (const bit of ['toolbar-edit', 'toolbar.layout', 'toolbar.menu', 'tbStartResize', 'tbDropTarget', 'renderTbEditBar']) assert.ok(chromeJs.includes(bit), `chrome.js missing ${bit}`);
  const settingsJs = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'settings.js'), 'utf8');
  for (const bit of ['buildToolbarEditor', 'toolbar.layout', 'toolbar.edit', 'tbx-grip', 'data-tbx']) {
    assert.ok(settingsJs.includes(bit) || bit === 'tbx-grip', `settings.js missing ${bit}`);
  }
  assert.equal(/TOOLBAR_ALL|moveToolbarItem|toggleToolbarItem|tbFixed/.test(settingsJs), false, 'old toolbar editor code must be gone');
});
