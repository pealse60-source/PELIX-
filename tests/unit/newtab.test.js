'use strict';
// New tab rail customization invariants: shared renderer model matches the main-process gatekeeper,
// settings patches are sanitized/clamped, and defaults are complete.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const NL = require(path.join(ROOT, 'main', 'newtab-layout.js'));
const { DEFAULT_SETTINGS, DEFAULT_NEWTAB_MAIN, DEFAULT_NEWTAB_FOOT } = require(path.join(ROOT, 'main', 'constants.js'));

function loadModel() {
  const src = fs.readFileSync(path.join(ROOT, 'renderer', 'shared', 'newtab-model.js'), 'utf8');
  const prev = Object.prototype.hasOwnProperty.call(global, 'window') ? global.window : undefined;
  global.window = {};
  try {
    vm.runInThisContext(src, { filename: 'newtab-model.js' });
    return global.window.PGNewtab;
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

test('new tab rail defaults exist in layout settings', () => {
  assert.deepEqual(DEFAULT_SETTINGS.layout.newtabMain, DEFAULT_NEWTAB_MAIN);
  assert.deepEqual(DEFAULT_SETTINGS.layout.newtabFoot, DEFAULT_NEWTAB_FOOT);
  assert.equal(DEFAULT_SETTINGS.layout.newtabSize, 44);
  assert.deepEqual(DEFAULT_SETTINGS.layout.newtabSizes, {});
  assert.equal(DEFAULT_SETTINGS.layout.newtabLayoutVersion, NL.LAYOUT_VERSION);
  assert.deepEqual(DEFAULT_SETTINGS.layout.newtabFree, {});
  assert.deepEqual(DEFAULT_NEWTAB_MAIN, ['newtab', 'history', 'bookmarks', 'downloads', 'passwords']);
  assert.equal(DEFAULT_NEWTAB_MAIN.includes('monitor'), false, 'monitor rail item removed');
  assert.deepEqual(DEFAULT_NEWTAB_FOOT, ['settings', 'more']);
});

test('shared new tab model matches the main-process registry and limits', () => {
  const m = loadModel();
  assert.deepEqual(m.MAIN, NL.MAIN_IDS);
  assert.deepEqual(m.FOOT, NL.FOOT_IDS);
  assert.deepEqual(m.ALL, NL.ALL_IDS);
  assert.deepEqual(m.DEFAULT_MAIN, NL.DEFAULT_MAIN);
  assert.deepEqual(m.DEFAULT_FOOT, NL.DEFAULT_FOOT);
  assert.equal(m.MIN_SIZE, NL.MIN_SIZE);
  assert.equal(m.MAX_SIZE, NL.MAX_SIZE);
  assert.equal(m.DEFAULT_SIZE, NL.DEFAULT_SIZE);
  assert.equal(m.zoneOf('newtab'), 'main');
  assert.equal(m.zoneOf('more'), 'foot');
  assert.equal(m.zoneOf('settings'), 'foot');
  assert.equal(m.zoneOf('nope'), '');
  for (const id of m.ALL) {
    assert.ok(m.ICON[id], `icon mapping missing for ${id}`);
    assert.ok(m.keyFor(id), `label key missing for ${id}`);
  }
  assert.equal(m.keyFor('more'), 'newtab.more');
  assert.equal(m.keyFor('history'), 'nav.history');
});

test('normalize drops unknown/duplicate items, keeps zones separate and clamps sizes', () => {
  const m = loadModel();
  const lay = m.normalize({
    newtabMain: ['history', 'history', 'more', 'evil'],
    newtabFoot: ['settings', 'settings', 'history', 'bogus'],
    newtabSize: 999,
    newtabSizes: { history: 5, settings: 100, more: '50', bogus: 40, downloads: 'abc' }
  });
  assert.deepEqual(lay.main, ['history', 'more'], 'any known id is allowed in the main zone');
  assert.deepEqual(lay.foot, ['settings'], 'an id already in main is dropped from foot');
  assert.equal(lay.size, NL.MAX_SIZE);
  assert.deepEqual(lay.sizes, { history: NL.MIN_SIZE, settings: NL.MAX_SIZE, more: 50 });
  const d = m.normalize();
  assert.deepEqual(d.main, m.DEFAULT_MAIN);
  assert.deepEqual(d.foot, m.DEFAULT_FOOT);
  assert.equal(d.size, m.DEFAULT_SIZE);
  assert.deepEqual(d.sizes, {});
  assert.equal(m.sizeOf(lay, 'newtab'), lay.size);
  assert.equal(m.sizeOf(lay, 'more'), 50);
  assert.equal(m.isHidden(lay, 'newtab'), true);
  assert.equal(m.isHidden(lay, 'more'), false);
  assert.equal(m.isHidden(lay, 'settings'), false);
  // Main-process gatekeeper produces the exact same normalized layout.
  assert.deepEqual(NL.normalizeLayout({
    newtabMain: ['history', 'history', 'more', 'evil'],
    newtabFoot: ['settings', 'settings', 'history', 'bogus'],
    newtabSize: 999,
    newtabSizes: { history: 5, settings: 100, more: '50', bogus: 40, downloads: 'abc' }
  }), lay);
});

test('saveLayout persists only changed keys and sanitizes patches', () => {
  const ctx = fakeCtx({ layout: { newtabMain: NL.DEFAULT_MAIN.slice(), newtabFoot: NL.DEFAULT_FOOT.slice(), newtabSize: 44, newtabSizes: {}, newtabLayoutVersion: NL.LAYOUT_VERSION } });
  const saved = NL.saveLayout(ctx, { foot: ['more', 'settings', 'more', 'nope'], sizes: { more: 100, newtab: 20 }, size: 10 });
  assert.deepEqual(saved.foot, ['more', 'settings']);
  assert.deepEqual(saved.main, NL.DEFAULT_MAIN);
  assert.deepEqual(saved.sizes, { more: 64, newtab: 32 });
  assert.equal(saved.size, 32);
  assert.deepEqual(ctx.writes.map((w) => w[0]).sort(), ['layout.newtabFoot', 'layout.newtabSize', 'layout.newtabSizes'].sort());
  // Removing everything is allowed (all buttons can be hidden; restorable later).
  const empty = NL.saveLayout(ctx, { main: [], foot: [] });
  assert.deepEqual(empty.main, []);
  assert.deepEqual(empty.foot, []);
  // Reset restores defaults and clears per-item sizes.
  const reset = NL.resetLayout(ctx);
  assert.deepEqual(reset.main, NL.DEFAULT_MAIN);
  assert.deepEqual(reset.foot, NL.DEFAULT_FOOT);
  assert.deepEqual(reset.sizes, {});
  assert.equal(reset.size, 44);
  assert.deepEqual(reset.free, {});
});

test('new tab layout write is harmless when values are unchanged', () => {
  const ctx = fakeCtx({ layout: { newtabMain: NL.DEFAULT_MAIN.slice(), newtabFoot: NL.DEFAULT_FOOT.slice(), newtabSize: 44, newtabSizes: {}, newtabLayoutVersion: NL.LAYOUT_VERSION } });
  NL.saveLayout(ctx, { main: NL.DEFAULT_MAIN.slice() });
  assert.equal(ctx.writes.length, 0, 'no store writes when the normalized layout is identical');
  // A legacy profile gets the version marker on its first save.
  const legCtx = fakeCtx({ layout: {} });
  const legSaved = NL.saveLayout(legCtx, {});
  assert.deepEqual(legSaved.main, NL.DEFAULT_MAIN);
  assert.deepEqual(legSaved.foot, NL.DEFAULT_FOOT);
  assert.ok(legCtx.writes.some((w) => w[0] === 'layout.newtabLayoutVersion' && w[1] === NL.LAYOUT_VERSION));
});

test('readLayout passes the stored lists so hidden buttons stay hidden', () => {
  const ctx = fakeCtx({ layout: { newtabMain: ['newtab'], newtabFoot: ['more'], newtabSize: 50, newtabSizes: { more: 60 }, newtabLayoutVersion: NL.LAYOUT_VERSION } });
  const read = NL.readLayout(ctx.settings);
  assert.deepEqual(read.main, ['newtab']);
  assert.deepEqual(read.foot, ['more']);
  assert.equal(read.size, 50);
  assert.deepEqual(read.sizes, { more: 60 });
  const saved = NL.saveLayout(ctx, { main: ['newtab', 'history'] });
  assert.deepEqual(saved.main, ['newtab', 'history']);
  assert.deepEqual(ctx.writes, [['layout.newtabMain', ['newtab', 'history']]]);
});

test('newtab pages load the shared model, edit host and IPC handler', () => {
  const newtabHtml = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'newtab.html'), 'utf8');
  const settingsHtml = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'settings.html'), 'utf8');
  assert.ok(newtabHtml.includes('pelix://shared/newtab-model.js'));
  assert.ok(settingsHtml.includes('pelix://shared/newtab-model.js'));
  assert.ok(newtabHtml.indexOf('newtab-model.js') < newtabHtml.indexOf('newtab/newtab.js'));
  assert.ok(settingsHtml.indexOf('newtab-model.js') < settingsHtml.indexOf('settings/settings.js'));
  assert.ok(newtabHtml.includes('id="ntEditBar"'), 'newtab page missing #ntEditBar');
  assert.ok(newtabHtml.includes('id="ntFreeLayer"'), 'newtab page missing #ntFreeLayer');
  const newtabJs = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'newtab.js'), 'utf8');
  for (const bit of ['newtab.layout', 'newtab.appearance', 'newtab-edit', 'setNtEdit', 'renderNtEditBar', 'ntDropTarget', 'toggleNtBlock', 'PGNewtab', 'freeNodes', 'applyFreeTransforms', 'startFreeDrag', 'startFreeResize', 'ntResetFreeObject', 'freeTileKey', 'renderFreeHud', 'tileIndexByKey', 'deleteFreeObject', 'obj-del', 'obj-shape', 'obj-size', 'cycleTileShape', 'saveAppearance', 'applyBlocks', 'bindEyeTracking', 'nt-eye-iris', 'nt-eye-glint', 'nt-eye-face', 'ntBanner', 'FREE_GROUPS', 'GROUP_KEYS', 'is-group', 'nt-free-group-bar', 'nt-free-grip']) {
    assert.ok(newtabJs.includes(bit), `newtab.js missing ${bit}`);
  }
  assert.ok(newtabJs.includes('tileId: tile.id'), 'tiles need a stable data-tile-id for free layout keys');
  const settingsJs = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'settings.js'), 'utf8');
  for (const bit of ['newtab.layout', 'newtab.appearance', 'newtabRailEdit', 'PGNewtab', 'ntLayout', 'svAppearance', 'startAppearanceDesc']) assert.ok(settingsJs.includes(bit), `settings.js missing ${bit}`);
  const ipcJs = fs.readFileSync(path.join(ROOT, 'main', 'ipc-internal.js'), 'utf8');
  assert.ok(ipcJs.includes("case 'newtab.layout'"), 'ipc-internal.js missing newtab.layout case');
  assert.ok(ipcJs.includes("case 'newtab.appearance'"), 'ipc-internal.js missing newtab.appearance case');
  const css = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'internal.css'), 'utf8');
  for (const bit of ['.nt-eye-tilt', '.nt-eye-blink', '.nt-banner-logo.nt-eye-face', '.nt-eye-iris', '.nt-eye-pupil', '.nt-eye-glint', '--ix', '--look', '@keyframes ntLogoPulse', '@keyframes ntIris', '@keyframes ntPupil', '@keyframes ntGlint', '@keyframes ntBlink', '.nt-cut.shape-round::before', '.nt-cut.shape-pill::before', '.nt-tile.size-s', '.nt-tile.size-l', '--panel-scale', '--ts']) {
    assert.ok(css.includes(bit), `internal.css missing ${bit}`);
  }
  assert.equal(css.includes('.nt-eclipse'), false, 'old eclipse hero must be replaced by the restored eye');
  assert.ok(newtabJs.includes("src: 'pelix://assets/brand/pelix-logo.png'"), 'the eye face must use the official brand logo');
  const uiJs = fs.readFileSync(path.join(ROOT, 'main', 'controller-ui.js'), 'utf8');
  assert.ok(uiJs.includes("'nt:edit'") && uiJs.includes("'newtab-edit'"), 'page context menu missing new tab edit entry');
});

test('free-form layout sanitization clamps offsets and scale, drops bad keys and defaults', () => {
  const m = loadModel();
  assert.equal(m.FREE_MIN_SCALE, NL.FREE_MIN_SCALE);
  assert.equal(m.FREE_MAX_SCALE, NL.FREE_MAX_SCALE);
  assert.equal(m.FREE_MAX_OFFSET, NL.FREE_MAX_OFFSET);
  assert.equal(m.FREE_KEY_RE.source, NL.FREE_KEY_RE.source);
  const raw = {
    clock: { x: '12.6', y: '-7.4', s: '1.337' },
    greet: { x: 1 },
    date: { x: 99999, y: -99999, s: 99 },
    weekday: { s: 0.01 },
    weather: { x: 0, y: 0, s: 1 },
    eye: { x: NaN, y: 'abc', s: 'xyz' },
    wordmark: null,
    search: [],
    top: '12',
    'tile:tile-youtube': { x: -40, y: 25, s: 2.5 },
    'tile-add': { x: 30, y: -10 },
    'tile:bad key!': { x: 5 },
    'tile:': { x: 5 },
    evil: { x: 5 },
    ['tile:' + 'a'.repeat(65)]: { x: 5 }
  };
  const expected = {
    clock: { x: 13, y: -7, s: 1.34 },
    greet: { x: 1, y: 0, s: 1 },
    date: { x: 4000, y: -4000, s: 3 },
    weekday: { x: 0, y: 0, s: 0.4 },
    'tile:tile-youtube': { x: -40, y: 25, s: 2.5 },
    'tile-add': { x: 30, y: -10, s: 1 }
  };
  assert.deepEqual(NL.sanitizeFree(raw), expected);
  assert.deepEqual(m.sanitizeFree(raw), expected);
  // Whole-block group keys are valid layout entries too.
  assert.deepEqual(NL.GROUP_KEYS, ['tiles', 'panel']);
  assert.deepEqual(m.GROUP_KEYS, NL.GROUP_KEYS);
  for (const g of NL.GROUP_KEYS) assert.ok(NL.FREE_KEY_RE.test(g), `free key regex must accept ${g}`);
  const groups = { tiles: { x: 12.4, y: -8, s: 1.2 }, panel: { x: 0, y: 0, s: 1.55 }, bogus: { x: 3 } };
  assert.deepEqual(NL.sanitizeFree(groups), { tiles: { x: 12, y: -8, s: 1.2 }, panel: { x: 0, y: 0, s: 1.55 } });
  assert.deepEqual(m.sanitizeFree(groups), NL.sanitizeFree(groups));
  assert.deepEqual(NL.sanitizeFree(null), {});
  assert.deepEqual(NL.sanitizeFree([1, 2]), {});
  assert.equal(NL.sanitizeFreeEntry({ x: 0, y: 0, s: 1 }), null);
  assert.equal(NL.sanitizeFreeEntry('bad'), null);
  // Free map is capped so a hostile payload cannot bloat settings.
  const many = {};
  for (let i = 0; i < NL.FREE_MAX_KEYS + 15; i++) many[`tile:k${i}`] = { x: i + 1 };
  assert.equal(Object.keys(NL.sanitizeFree(many)).length, NL.FREE_MAX_KEYS);
});

test('free-form layout persists through saveLayout and survives unrelated patches', () => {
  const ctx = fakeCtx({ layout: { newtabMain: NL.DEFAULT_MAIN.slice(), newtabFoot: NL.DEFAULT_FOOT.slice(), newtabSize: 44, newtabSizes: {}, newtabFree: { eye: { x: 10, y: -5, s: 1.2 } }, newtabLayoutVersion: NL.LAYOUT_VERSION } });
  // Unrelated patches keep the saved free layout and write nothing for it.
  const moved = NL.saveLayout(ctx, { main: ['newtab', 'history'] });
  assert.deepEqual(moved.free, { eye: { x: 10, y: -5, s: 1.2 } });
  assert.deepEqual(ctx.writes.map((w) => w[0]), ['layout.newtabMain']);
  // Patching free writes just layout.newtabFree, sanitized.
  const ctx2 = fakeCtx({ layout: { newtabMain: NL.DEFAULT_MAIN.slice(), newtabFoot: NL.DEFAULT_FOOT.slice(), newtabSize: 44, newtabSizes: {}, newtabFree: { eye: { x: 10, y: -5, s: 1.2 } }, newtabLayoutVersion: NL.LAYOUT_VERSION } });
  const saved = NL.saveLayout(ctx2, { free: { eye: { x: 0, y: 0, s: 1 }, clock: { x: 25, y: 40, s: 1 } } });
  assert.deepEqual(saved.free, { clock: { x: 25, y: 40, s: 1 } });
  assert.deepEqual(ctx2.writes, [['layout.newtabFree', { clock: { x: 25, y: 40, s: 1 } }]]);
  // A legacy profile with no newtabFree reads as an empty map.
  const legacy = NL.readLayout(fakeCtx({ layout: { newtabLayoutVersion: NL.LAYOUT_VERSION } }).settings);
  assert.deepEqual(legacy.free, {});
  // Reset clears both rail and free layouts.
  const reset = NL.saveLayout(ctx2, { reset: true });
  assert.deepEqual(reset.free, {});
  assert.ok(ctx2.writes.some((w) => w[0] === 'layout.newtabFree' && Object.keys(w[1]).length === 0));
});

test('appearance sanitization and cycling mirror the main-process gatekeeper', () => {
  const m = loadModel();
  assert.deepEqual(m.SHAPES, NL.SHAPES);
  assert.deepEqual(m.TILE_SIZES, NL.TILE_SIZES);
  assert.equal(m.TILE_SCALE_MIN, NL.TILE_SCALE_MIN);
  assert.equal(m.TILE_SCALE_MAX, NL.TILE_SCALE_MAX);
  assert.equal(m.PANEL_SCALE_MIN, NL.PANEL_SCALE_MIN);
  assert.equal(m.PANEL_SCALE_MAX, NL.PANEL_SCALE_MAX);
  assert.deepEqual(m.APPEARANCE_KEYS, NL.APPEARANCE_KEYS);
  assert.deepEqual(m.APPEARANCE_PATHS, NL.APPEARANCE_PATHS);
  assert.deepEqual(m.DEFAULT_APPEARANCE, NL.DEFAULT_APPEARANCE);
  assert.deepEqual(m.DEFAULT_APPEARANCE, { tileShape: 'cut', tileSize: 100, panelShape: 'cut', panelSize: 100, showAddTile: true, showBanner: true, showSearch: true, showMusic: true, showTop: true });
  const raw = { tileShape: 'hexagon', tileSize: 999, panelShape: 'pill', panelSize: 5, showAddTile: false, showBanner: 'no', showSearch: 0, showMusic: null, showTop: undefined, extra: 'ignored' };
  const exp = { tileShape: 'cut', tileSize: 140, panelShape: 'pill', panelSize: 80, showAddTile: false, showBanner: true, showSearch: true, showMusic: true, showTop: true };
  assert.deepEqual(NL.sanitizeAppearance(raw), exp);
  assert.deepEqual(m.sanitizeAppearance(raw), exp);
  const low = { tileSize: '12', panelSize: -40 };
  assert.equal(NL.sanitizeAppearance(low).tileSize, 70);
  assert.equal(NL.sanitizeAppearance(low).panelSize, 80);
  assert.equal(NL.sanitizeAppearance({ tileSize: 'abc', panelSize: NaN }).tileSize, 100);
  // Shapes and size steps cycle in order in both directions and wrap around.
  assert.equal(NL.nextShape('cut'), 'round'); assert.equal(NL.nextShape('round', 1), 'square');
  assert.equal(NL.nextShape('square', 1), 'pill'); assert.equal(NL.nextShape('pill', 1), 'cut');
  assert.equal(NL.nextShape('cut', -1), 'pill'); assert.equal(NL.nextShape('bogus', 1), 'round');
  assert.equal(NL.nextTileSize('m'), 'l'); assert.equal(NL.nextTileSize('l'), 's'); assert.equal(NL.nextTileSize('s'), 'm');
  assert.equal(NL.nextTileSize('l', -1), 'm'); assert.equal(NL.nextTileSize('bogus'), 'l');
  for (const sh of NL.SHAPES) assert.equal(m.nextShape(sh), NL.nextShape(sh));
  for (const sz of NL.TILE_SIZES) assert.equal(m.nextTileSize(sz), NL.nextTileSize(sz));
  // Settings defaults include the appearance keys so state.get always exposes them.
  for (const [k, v] of Object.entries(NL.DEFAULT_APPEARANCE)) assert.equal(DEFAULT_SETTINGS.startPage[k], v, `startPage.${k} default`);
});

test('saveAppearance persists only changed keys, clamps values and supports reset', () => {
  const ctx = fakeCtx({ startPage: { tileShape: 'cut', tileSize: 100, panelShape: 'cut', panelSize: 100, showAddTile: true, showBanner: true, showSearch: true, showMusic: true, showTop: true } });
  const cur = NL.readAppearance(ctx.settings);
  assert.deepEqual(cur, NL.DEFAULT_APPEARANCE);
  const saved = NL.saveAppearance(ctx, { tileShape: 'pill', tileSize: 500, panelShape: 'square', panelSize: '55', showBanner: false });
  assert.deepEqual(saved, { tileShape: 'pill', tileSize: 140, panelShape: 'square', panelSize: 80, showAddTile: true, showBanner: false, showSearch: true, showMusic: true, showTop: true });
  assert.deepEqual(ctx.writes, [
    ['startPage.tileShape', 'pill'], ['startPage.tileSize', 140], ['startPage.panelShape', 'square'],
    ['startPage.panelSize', 80], ['startPage.showBanner', false]
  ]);
  // No-op patch writes nothing; an empty payload keeps every value.
  ctx.writes.length = 0;
  assert.deepEqual(NL.saveAppearance(ctx, {}), saved);
  assert.deepEqual(NL.saveAppearance(ctx, { tileShape: 'pill', showSearch: true, bogus: 1 }), saved, 'no-op patch keeps hidden blocks hidden');
  assert.deepEqual(ctx.writes, [], 'no-op patch must not write anything');
  // Only an explicit false hides a block; any other value keeps it visible.
  assert.equal(NL.saveAppearance(ctx, { showBanner: 'yes' }).showBanner, true);
  assert.equal(NL.sanitizeAppearance({ showBanner: 0 }).showBanner, true);
  NL.saveAppearance(ctx, { showBanner: false });
  ctx.writes.length = 0;
  assert.deepEqual(NL.readAppearance(ctx.settings), saved);
  // reset:true restores defaults, writing back every key that differed.
  NL.saveAppearance(ctx, { reset: true });
  assert.deepEqual(NL.readAppearance(ctx.settings), NL.DEFAULT_APPEARANCE);
  assert.deepEqual(ctx.writes.map((w) => w[0]).sort(), ['startPage.panelShape', 'startPage.panelSize', 'startPage.showBanner', 'startPage.tileShape', 'startPage.tileSize']);
  // Garbage payloads never throw and never pollute settings.
  assert.deepEqual(NL.saveAppearance(ctx, null), NL.DEFAULT_APPEARANCE);
  assert.deepEqual(NL.saveAppearance(ctx, [1, 2, 3]), NL.DEFAULT_APPEARANCE);
});

test('new tab editor localization keys exist in both locales', () => {
  const ru = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'ru.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'en.json'), 'utf8'));
  const keys = ['edit', 'editAdd', 'editBlocks', 'editDone', 'editDropHere', 'editHidden', 'editHide', 'editHint', 'editReset', 'editResetTitle', 'editResize', 'editSelected', 'editTitle',
    'freeLabelTop', 'freeLabelClock', 'freeLabelGreet', 'freeLabelDate', 'freeLabelWeekday', 'freeLabelWeather', 'freeLabelEye', 'freeLabelWordmark', 'freeLabelSearch', 'freeLabelMusic', 'freeSelected', 'freeResetObj',
    'eyeAria', 'shapeCut', 'shapeRound', 'shapeSquare', 'shapePill', 'tileSizeS', 'tileSizeM', 'tileSizeL', 'tileShape', 'tileShapeHint', 'panelShape', 'panelShapeHint', 'sizeLess', 'sizeMore', 'editTiles', 'editPanel', 'freeDeleteObj',
    'blockBanner', 'blockSearch', 'blockMusic', 'blockTop', 'blockAddTile', 'tileRemove', 'tileRemoveConfirm', 'tileResize',
    'freeLabelTiles', 'freeLabelPanel'];
  for (const k of keys) {
    assert.equal(typeof ru.newtab[k], 'string', `ru.newtab.${k}`);
    assert.equal(typeof en.newtab[k], 'string', `en.newtab.${k}`);
    assert.ok(ru.newtab[k].length > 0 && en.newtab[k].length > 0, `empty locale value for newtab.${k}`);
  }
  const sKeys = ['newtabRail', 'newtabRailDesc', 'newtabRailEdit', 'newtabRailEditTitle', 'newtabRailReset', 'newtabRailResetToast', 'newtabRailHidden', 'newtabRailNoneHidden', 'newtabRailSize', 'newtabRailSizeDesc',
    'startAppearance', 'startAppearanceDesc', 'tileShape', 'tileShapeDesc', 'tileSize', 'tileSizeDesc', 'tileSizeValue', 'panelShape', 'panelShapeDesc', 'panelSize', 'panelSizeDesc', 'resetAppearance', 'resetAppearanceDone',
    'showBannerDesc', 'showSearchDesc', 'showMusicDesc', 'showTopDesc', 'showAddTileDesc', 'showClock', 'showDate', 'showWeather', 'showWorkspaces'];
  for (const k of sKeys) {
    assert.equal(typeof ru.settings[k], 'string', `ru.settings.${k}`);
    assert.equal(typeof en.settings[k], 'string', `en.settings.${k}`);
    assert.ok(ru.settings[k].length > 0 && en.settings[k].length > 0, `empty locale value for settings.${k}`);
  }
});
