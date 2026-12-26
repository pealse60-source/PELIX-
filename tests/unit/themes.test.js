'use strict';
// Theme bundles, Easy Setup appearance patches, shared GX presets and cursor themes.
// These are the pure data paths behind Settings → Appearance and the Easy Setup overlay.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const codec = require(path.join(ROOT, 'main', 'theme-codec.js'));
const presets = require(path.join(ROOT, 'renderer', 'shared', 'gx-presets.js'));
const cursors = require(path.join(ROOT, 'renderer', 'shared', 'cursors.js'));

const ru = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'ru.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'en.json'), 'utf8'));
const hasKey = (dict, dotted) => {
  let cur = dict;
  for (const p of dotted.split('.')) { if (!cur || typeof cur !== 'object' || !(p in cur)) return false; cur = cur[p]; }
  return typeof cur === 'string' && cur.length > 0;
};

// ── main/theme-codec.js ─────────────────────────────────────────
test('theme-codec: sanitizeTheme normalizes hex, clamps numbers and drops unknown keys', () => {
  const out = codec.sanitizeTheme({
    accent: 'FF2A3D', accent2: '#abc', bg: 'red', mode: 'light', tabStyle: 'square', density: 'huge',
    radius: 999, glowStrength: -2, opacity: 0.4, uiScale: '1.2', blur: false, __proto__: 'x', evil: 'nope'
  });
  assert.deepEqual(out, {
    accent: '#ff2a3d', accent2: '#aabbcc', mode: 'light', tabStyle: 'square',
    radius: 24, glowStrength: 0, opacity: 0.6, uiScale: 1.2, blur: false
  });
  assert.equal(Object.prototype.hasOwnProperty.call(out, 'evil'), false);
  assert.deepEqual(codec.sanitizeTheme(null), {});
  assert.deepEqual(codec.sanitizeTheme({ animations: 'off', tabStyle: 'blob', radius: 'NaN' }), { animations: 'off' });
});

test('theme-codec: sanitizeWallpaper only accepts known built-in, live and none choices', () => {
  assert.deepEqual(codec.sanitizeWallpaper({ type: 'none' }), { type: 'none' });
  assert.deepEqual(codec.sanitizeWallpaper({ type: 'builtin', value: 'carbon-pulse' }), { type: 'builtin', value: 'carbon-pulse' });
  assert.deepEqual(codec.sanitizeWallpaper({ type: 'live', value: 'eclipse' }), { type: 'live', value: 'eclipse' });
  assert.equal(codec.sanitizeWallpaper({ type: 'builtin', value: '../../secret' }), null);
  assert.equal(codec.sanitizeWallpaper({ type: 'custom', value: 'my.png' }), null, 'custom uploads stay local to a profile');
  assert.equal(codec.sanitizeWallpaper('builtin'), null);
});

test('theme-codec: buildThemeBundle + parseThemeBundle round-trip a complete look', () => {
  const gx = presets.PRESETS.find((p) => p.id === 'gx');
  const patch = codec.sanitizePatch(presets.presetPatch(gx));
  const settings = {};
  for (const [k, v] of Object.entries(patch)) {
    const parts = k.split('.');
    let cur = settings;
    for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]] = cur[parts[i]] || {};
    cur[parts[parts.length - 1]] = v;
  }
  const bundle = codec.buildThemeBundle(settings, '  Night   neon  ', 1700000000000);
  assert.equal(bundle.format, 'pelix-theme');
  assert.equal(bundle.version, 1);
  assert.equal(bundle.name, 'Night neon');
  assert.equal(bundle.savedAt, 1700000000000);
  assert.deepEqual(bundle.theme, settings.theme);
  assert.deepEqual(bundle.wallpaper, { type: 'builtin', value: 'carbon-pulse' });

  const parsed = codec.parseThemeBundle(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.bundle, bundle);
  const flat = codec.bundlePatch(parsed.bundle);
  for (const [k, v] of Object.entries(patch)) assert.equal(flat[k], v, `bundle patch keeps ${k}`);
});

test('theme-codec: parseThemeBundle rejects malformed, foreign and oversized files', () => {
  const good = { format: 'pelix-theme', version: 1, name: 'T', theme: { accent: '#112233' } };
  assert.equal(codec.parseThemeBundle('{not json').error, 'invalid_json');
  assert.equal(codec.parseThemeBundle('[]').error, 'invalid_format');
  assert.equal(codec.parseThemeBundle('{}').error, 'invalid_format');
  assert.equal(codec.parseThemeBundle({ ...good, version: 2 }).error, 'unsupported_version');
  assert.equal(codec.parseThemeBundle({ ...good, theme: {} }).error, 'empty_theme');
  assert.equal(codec.parseThemeBundle({ ...good, theme: { accent: 'nope' } }).error, 'empty_theme');
  assert.equal(codec.parseThemeBundle('x'.repeat(codec.MAX_IMPORT_BYTES + 1)).error, 'too_large');
  const dirty = codec.parseThemeBundle({ ...good, theme: { accent: '#ABC', radius: 500, script: 'x' }, wallpaper: { type: 'builtin', value: 'graphite-grid' } });
  assert.equal(dirty.ok, true);
  assert.deepEqual(dirty.bundle.theme, { accent: '#aabbcc', radius: 24 });
  assert.deepEqual(dirty.bundle.wallpaper, { type: 'builtin', value: 'graphite-grid' });
});

test('theme-codec: sanitizePatch is a strict appearance whitelist for the overlay', () => {
  const raw = {
    'theme.accent': '#112233', 'theme.density': 'compact', 'theme.radius': 2, 'theme.blur': false,
    'theme.unknown': 'drop', 'theme.mode': 'sepia', 'theme.accent.sub': '#000',
    'layout.bookmarksBar': false, 'layout.musicBar': true, 'layout.sidebar.visible': false,
    'layout.tabPosition': 'left', 'startPage.effects.glow': true,
    'startPage.wallpaper.type': 'builtin', 'startPage.wallpaper.value': 'carbon-pulse',
    'personalization.cursor': 'blade',
    'privacy.adblockEnabled': false, 'advanced.hardwareAcceleration': false, 'layout.sidebar.width': 900,
    'startPage.tiles': [], 'theme.uiScale': 99, 'theme.animations': 'off'
  };
  const clean = codec.sanitizePatch(raw);
  assert.deepEqual(clean, {
    'layout.bookmarksBar': false, 'layout.musicBar': true, 'layout.sidebar.visible': false,
    'layout.tabPosition': 'left', 'startPage.effects.glow': true,
    'personalization.cursor': 'blade',
    'startPage.wallpaper.type': 'builtin', 'startPage.wallpaper.value': 'carbon-pulse',
    'theme.accent': '#112233', 'theme.density': 'compact', 'theme.radius': 2, 'theme.blur': false,
    'theme.uiScale': 1.3, 'theme.animations': 'off'
  });
  // Unpaired or unknown wallpaper halves are ignored as a whole.
  assert.deepEqual(codec.sanitizePatch({ 'startPage.wallpaper.type': 'none' }), { 'startPage.wallpaper.type': 'none' });
  assert.deepEqual(codec.sanitizePatch({ 'startPage.wallpaper.type': 'builtin' }), {});
  assert.deepEqual(codec.sanitizePatch({ 'startPage.wallpaper.type': 'builtin', 'startPage.wallpaper.value': '../x' }), {});
  assert.deepEqual(codec.sanitizePatch({ 'startPage.wallpaper.value': 'carbon-pulse' }), {});
  // Cursor ids are path-free tokens.
  for (const bad of ['', '../x', 'a/b', 'a\\b', 'x'.repeat(121), 'ok\u0000']) {
    assert.equal(codec.sanitizePatch({ 'personalization.cursor': bad })[ 'personalization.cursor'], undefined, `rejects cursor ${JSON.stringify(bad.slice(0, 12))}`);
  }
  assert.equal(codec.sanitizePatch({ 'personalization.cursor': 'gx-blade.png' })['personalization.cursor'], 'gx-blade.png');
  assert.deepEqual(codec.sanitizePatch(null), {});
});

test('theme-codec: all shared presets and accent patches survive the overlay whitelist unchanged', () => {
  for (const p of presets.PRESETS) {
    const patch = presets.presetPatch(p);
    assert.deepEqual(codec.sanitizePatch(patch), patch, `preset ${p.id} must be fully accepted by the gatekeeper`);
    assert.ok(Object.keys(patch).length > 8, `preset ${p.id} is a full look, not just colors`);
  }
  for (const a of presets.ACCENTS) {
    const patch = presets.accentPatch(a);
    assert.deepEqual(codec.sanitizePatch(patch), patch, `accent ${a.id}`);
  }
  for (const type of ['builtin', 'live', 'none']) {
    const values = type === 'builtin' ? presets.BUILTIN_WALLPAPERS : type === 'live' ? presets.LIVE_WALLPAPERS : [''];
    for (const v of values) {
      const patch = presets.wallpaperPatch(type, v);
      assert.ok(patch, `${type}/${v} yields a patch`);
      assert.deepEqual(codec.sanitizePatch(patch), patch, `${type}/${v}`);
    }
  }
  assert.equal(presets.wallpaperPatch('builtin', 'nope'), null);
  assert.equal(presets.wallpaperPatch('custom', 'x.png'), null);
});

test('theme-codec: saved theme library sanitizes entries and enforces the 30-theme limit', () => {
  const entry = (i, extra) => ({ id: `th-${i}`, name: `Theme ${i}`, theme: { accent: '#112233' }, createdAt: 1000 + i, ...(extra || {}) });
  const many = Array.from({ length: 40 }, (_, i) => entry(i));
  const clean = codec.sanitizeSavedThemes([entry(1), entry(1, { name: 'dup' }), { id: 'bad id', name: 'x', theme: { accent: '#fff' } }, entry(2, { theme: {} }), entry(3, { name: '   ' }), entry(4), ...many]);
  assert.equal(clean.length, codec.MAX_THEMES);
  assert.equal(clean[0].name, 'Theme 1');
  assert.equal(clean[1].name, 'Theme 4', 'invalid and duplicate-id entries are skipped');
  assert.equal(clean[2].name, 'Theme 0', 'later entries still fill the library up to the limit');
  assert.equal(new Set(clean.map((x) => x.id)).size, clean.length);
  assert.equal(clean.some((x) => x.name === 'dup'), false);
  assert.deepEqual(codec.sanitizeSavedThemes('nope'), []);
  assert.deepEqual(codec.sanitizeSavedTheme({ id: 'th-x', name: 'X', theme: { accent: '#abc' }, wallpaper: { type: 'none' }, createdAt: 'soon' }),
    { id: 'th-x', name: 'X', theme: { accent: '#aabbcc' }, wallpaper: { type: 'none' }, createdAt: 0 });
});

test('theme-codec: uniqueThemeName avoids collisions and slugify yields a safe export filename', () => {
  const list = [{ name: 'Night neon' }, { name: 'night neon (2)' }];
  assert.equal(codec.uniqueThemeName(list, 'Plain'), 'Plain');
  assert.equal(codec.uniqueThemeName(list, 'Night   neon'), 'Night neon (3)');
  assert.equal(codec.uniqueThemeName([], ''), 'Theme');
  const long = codec.uniqueThemeName([{ name: 'x'.repeat(40) }], 'x'.repeat(40));
  assert.ok(long.length <= 40 && long.endsWith(' (2)'));
  assert.equal(codec.slugify('Ночной неон / GX!'), 'ночной-неон-gx.pelix-theme.json');
  assert.equal(codec.slugify('../../etc/passwd'), 'etc-passwd.pelix-theme.json');
  assert.equal(codec.slugify(''), 'pelix-theme.pelix-theme.json');
});

test('theme-codec: applyPatch writes each key once and saves once', () => {
  const calls = [];
  const store = { set(k, v) { calls.push(['set', k, v]); }, save() { calls.push(['save']); } };
  assert.equal(codec.applyPatch(store, { 'theme.accent': '#112233', 'layout.tabPosition': 'left' }), 2);
  assert.deepEqual(calls, [['set', 'theme.accent', '#112233'], ['set', 'layout.tabPosition', 'left'], ['save']]);
  calls.length = 0;
  assert.equal(codec.applyPatch(store, {}), 0);
  assert.deepEqual(calls, [], 'empty patch must not touch the store');
});

// ── renderer/shared/gx-presets.js ───────────────────────────────
test('gx-presets: every preset is a complete unique look and the GX preset matches the Opera GX-like minimalism', () => {
  const ids = presets.PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('gx'));
  for (const p of presets.PRESETS) {
    assert.ok(hasKey(ru, `settings.preset.${p.id}`), `ru label for ${p.id}`);
    assert.ok(hasKey(en, `settings.preset.${p.id}`), `en label for ${p.id}`);
    for (const k of codec.COLORS) assert.match(p.colors[k], /^#[0-9a-f]{6}$/, `${p.id}.colors.${k}`);
    assert.ok(codec.ENUMS.tabStyle.includes(p.style.tabStyle), `${p.id} tab style`);
    assert.ok(codec.ENUMS.density.includes(p.style.density), `${p.id} density`);
    assert.equal(typeof p.style.blur, 'boolean');
    assert.equal(typeof p.style.glowStrength, 'number');
  }
  const gx = presets.PRESETS.find((p) => p.id === 'gx');
  assert.equal(gx.style.tabStyle, 'square');
  assert.equal(gx.style.density, 'compact');
  assert.equal(gx.style.radius, 2);
  assert.equal(gx.style.blur, false);
  assert.deepEqual(gx.wallpaper, { type: 'builtin', value: 'carbon-pulse' });
  assert.deepEqual(presets.matchPreset({ mode: 'dark', accent: '#FF2A3D', bg: '#050506' }, gx), true);
  assert.equal(presets.matchPreset({ mode: 'light', accent: '#ff2a3d', bg: '#050506' }, gx), false);
  assert.equal(presets.matchPreset({ accent: '#ff2a3d' }, gx), false);
});

// ── renderer/shared/cursors.js ──────────────────────────────────
test('cursors: built-in pointers are self-contained SVG data URIs with unique ids and labels', () => {
  const ids = cursors.BUILTIN.map((c) => c.id);
  assert.deepEqual(ids, ['gx', 'blade', 'dot', 'cross']);
  for (const c of cursors.BUILTIN) {
    assert.ok(hasKey(ru, c.key), `ru ${c.key}`);
    assert.ok(hasKey(en, c.key), `en ${c.key}`);
    assert.ok(hasKey(en, `settings.cursors.${c.id}`), `en settings.cursors.${c.id}`);
    assert.match(cursors.dataUri(c), /^data:image\/svg\+xml;charset=utf-8,%3Csvg%20/);
    const value = cursors.cssValue(c);
    assert.ok(value.includes('url("data:image/svg+xml') && value.endsWith(' default'));
    const decoded = decodeURIComponent(value.slice(value.indexOf(',') + 1, value.indexOf('"', value.indexOf(','))));
    assert.deepEqual(decoded.match(/https?:\/\/[^\s"']+/g) || [], ['http://www.w3.org/2000/svg'], 'built-in cursors never reference the network');
  }
});

test('cursors: resolve picks system, built-in, imported media or falls back to system', () => {
  assert.deepEqual(cursors.resolve({}, []), { id: 'system', kind: 'system', builtin: true, value: '' });
  assert.deepEqual(cursors.resolve({ personalization: { cursor: 'system' } }, []), { id: 'system', kind: 'system', builtin: true, value: '' });
  const blade = cursors.resolve({ personalization: { cursor: 'blade' } }, []);
  assert.equal(blade.kind, 'builtin');
  assert.equal(blade.id, 'blade');
  const media = [{ file: 'my-gx.ani', name: 'My GX', url: 'pelix-media://p/cursors/my-gx.ani' }];
  const custom = cursors.resolve({ personalization: { cursor: 'my-gx.ani' } }, media);
  assert.equal(custom.kind, 'custom');
  assert.equal(custom.file, 'my-gx.ani');
  assert.equal(custom.value, 'url("pelix-media://p/cursors/my-gx.ani") 4 4, default');
  const byName = cursors.resolve({ personalization: { cursor: 'My GX' } }, media);
  assert.equal(byName.kind, 'custom');
  const missing = cursors.resolve({ personalization: { cursor: 'deleted.cur' } }, media);
  assert.equal(missing.kind, 'system');
  const remote = cursors.resolve({ personalization: { cursor: 'evil.cur' } }, [{ file: 'evil.cur', url: 'https://example.com/evil.cur' }]);
  assert.equal(remote.kind, 'system', 'only pelix-media:// URLs are accepted');
});

test('cursors: apply sets --pelix-cursor and toggles body.pelix-cur, and clears them for system', () => {
  const props = new Map();
  const classes = new Set();
  const doc = {
    documentElement: { style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) } },
    body: { classList: { toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); } } }
  };
  const r = cursors.apply({ personalization: { cursor: 'dot' } }, [], doc);
  assert.equal(r.id, 'dot');
  assert.ok(props.get('--pelix-cursor').includes('data:image/svg+xml'));
  assert.equal(classes.has('pelix-cur'), true);
  cursors.apply({ personalization: { cursor: 'system' } }, [], doc);
  assert.equal(props.has('--pelix-cursor'), false);
  assert.equal(classes.has('pelix-cur'), false);
});

// ── Static wiring / localization ────────────────────────────────
test('Easy Setup, theme library and cursor keys exist in both locales', () => {
  const keys = [
    'menu.easySetup', 'setup.title', 'setup.close', 'setup.style', 'setup.accent', 'setup.panels', 'setup.wallpaper',
    'setup.allSettings', 'setup.reset', 'setup.tabRounded', 'setup.tabSquare', 'setup.tabPill', 'setup.tgBookmarks',
    'setup.tgMusic', 'setup.tgSidebar', 'setup.tgVerticalTabs', 'setup.tgGlow', 'setup.tgBlur', 'setup.wallNone',
    'settings.preset.gx', 'settings.themeLib.title', 'settings.themeLib.desc', 'settings.themeLib.save',
    'settings.themeLib.saveTitle', 'settings.themeLib.nameLabel', 'settings.themeLib.namePlaceholder',
    'settings.themeLib.import', 'settings.themeLib.export', 'settings.themeLib.exportHint', 'settings.themeLib.fileType',
    'settings.themeLib.saved', 'settings.themeLib.applied', 'settings.themeLib.removeConfirm',
    'settings.themeLib.exported', 'settings.themeLib.imported', 'settings.themeLib.applyTitle', 'settings.themeLib.defaultName',
    'settings.themeLib.remove', 'settings.themeLib.errName', 'settings.themeLib.errLimit', 'settings.themeLib.errLarge',
    'settings.themeLib.errJson', 'settings.themeLib.errFormat', 'settings.themeLib.errVersion', 'settings.themeLib.errEmpty',
    'settings.themeLib.errRead', 'settings.themeLib.errNotFound',
    'settings.cursor', 'settings.cursorDesc', 'settings.cursorRemove', 'settings.cursorRemoveConfirm',
    'settings.cursorImport', 'settings.cursorOpenFolder', 'settings.cursorImportHint', 'settings.cursorHoverHint',
    'settings.cursorImported', 'settings.cursorImportNone',
    'settings.cursors.system', 'settings.cursors.gx', 'settings.cursors.blade', 'settings.cursors.dot', 'settings.cursors.cross'
  ];
  for (const lang of [ru, en]) {
    for (const k of keys) assert.ok(hasKey(lang, k), `${k} (${lang === ru ? 'ru' : 'en'})`);
  }
});

test('every page that applies themes loads the shared cursor helper, and preset users load gx-presets', () => {
  const html = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const cursorPages = ['renderer/chrome/index.html', 'renderer/chrome/side.html', 'renderer/overlay/index.html'];
  for (const rel of cursorPages) {
    const src = html(rel);
    assert.match(src, /src="pelix:\/\/shared\/cursors\.js"/, `${rel} loads cursors.js`);
    assert.match(src, /img-src[^;]*pelix-media:/, `${rel} CSP allows pelix-media images/cursors`);
  }
  for (const rel of fs.readdirSync(path.join(ROOT, 'renderer', 'internal')).filter((f) => f.endsWith('.html'))) {
    const src = html(path.join('renderer', 'internal', rel));
    assert.match(src, /src="pelix:\/\/shared\/cursors\.js"/, `internal/${rel} loads cursors.js`);
  }
  assert.ok(html('renderer/internal/settings.html').indexOf('shared/cursors.js') < html('renderer/internal/settings.html').indexOf('shared/ui.js'));
  assert.match(html('renderer/internal/settings.html'), /src="pelix:\/\/shared\/gx-presets\.js"/);
  assert.match(html('renderer/overlay/index.html'), /src="pelix:\/\/shared\/gx-presets\.js"/);
  // The internals must not keep their own copy of the preset tables.
  const settingsJs = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'settings.js'), 'utf8');
  assert.match(settingsJs, /window\.PGPresets/);
  assert.equal(/const PRESETS = \[/.test(settingsJs), false, 'settings.js uses the shared presets');
  // Overlay renders the panel and forwards patches to the validated command.
  const overlayJs = fs.readFileSync(path.join(ROOT, 'renderer', 'overlay', 'overlay.js'), 'utf8');
  assert.match(overlayJs, /case 'setup': node = buildSetup\(o\)/);
  assert.match(overlayJs, /cmd: 'setup:apply'/);
  const uiCss = fs.readFileSync(path.join(ROOT, 'renderer', 'overlay', 'overlay.css'), 'utf8');
  assert.match(uiCss, /\.ov-setup\b/);
  assert.match(uiCss, /\.st-presets\b/);
});
