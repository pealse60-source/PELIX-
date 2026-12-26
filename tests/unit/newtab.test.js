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
  for (const bit of ['newtab.layout', 'newtab-edit', 'setNtEdit', 'renderNtEditBar', 'ntDropTarget', 'toggleNtBlock', 'PGNewtab', 'freeNodes', 'applyFreeTransforms', 'startFreeDrag', 'startFreeResize', 'ntResetFreeObject', 'freeTileKey', 'renderFreeHud']) {
    assert.ok(newtabJs.includes(bit), `newtab.js missing ${bit}`);
  }
  assert.ok(newtabJs.includes('dataset: { tileId: tile.id }'), 'tiles need a stable data-tile-id for free layout keys');
  const settingsJs = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'settings.js'), 'utf8');
  for (const bit of ['newtab.layout', 'newtabRailEdit', 'PGNewtab', 'ntLayout']) assert.ok(settingsJs.includes(bit), `settings.js missing ${bit}`);
  const ipcJs = fs.readFileSync(path.join(ROOT, 'main', 'ipc-internal.js'), 'utf8');
  assert.ok(ipcJs.includes("case 'newtab.layout'"), 'ipc-internal.js missing newtab.layout case');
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

test('new tab editor localization keys exist in both locales', () => {
  const ru = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'ru.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'en.json'), 'utf8'));
  const keys = ['edit', 'editAdd', 'editBlocks', 'editDone', 'editDropHere', 'editHidden', 'editHide', 'editHint', 'editReset', 'editResetTitle', 'editResize', 'editSelected', 'editTitle',
    'freeLabelTop', 'freeLabelClock', 'freeLabelGreet', 'freeLabelDate', 'freeLabelWeekday', 'freeLabelWeather', 'freeLabelEye', 'freeLabelWordmark', 'freeLabelSearch', 'freeLabelMusic', 'freeSelected', 'freeResetObj'];
  for (const k of keys) {
    assert.equal(typeof ru.newtab[k], 'string', `ru.newtab.${k}`);
    assert.equal(typeof en.newtab[k], 'string', `en.newtab.${k}`);
  }
  const sKeys = ['newtabRail', 'newtabRailDesc', 'newtabRailEdit', 'newtabRailEditTitle', 'newtabRailReset', 'newtabRailResetToast', 'newtabRailHidden', 'newtabRailNoneHidden', 'newtabRailSize', 'newtabRailSizeDesc'];
  for (const k of sKeys) {
    assert.equal(typeof ru.settings[k], 'string', `ru.settings.${k}`);
    assert.equal(typeof en.settings[k], 'string', `en.settings.${k}`);
  }
});
