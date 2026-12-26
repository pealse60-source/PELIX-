'use strict';
// Locale invariants for PELIX: both dictionaries must stay structurally identical, placeholders must match,
// and section entries used as labels (perf.<id>) must resolve to a short human-readable name.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const ru = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'ru.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'en.json'), 'utf8'));

function flatten(obj, prefix, out) {
  out = out || {};
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

test('ru and en dictionaries have the same leaf keys', () => {
  const a = Object.keys(flatten(ru)).sort();
  const b = Object.keys(flatten(en)).sort();
  assert.deepEqual(a.filter((k) => !b.includes(k)), [], 'keys missing in en.json');
  assert.deepEqual(b.filter((k) => !a.includes(k)), [], 'keys missing in ru.json');
  assert.ok(a.length > 1000, `expected a full dictionary, got ${a.length} keys`);
});

test('no empty translations and matching {placeholders}', () => {
  const a = flatten(ru);
  const b = flatten(en);
  const ph = (s) => (String(s).match(/\{[A-Za-z0-9_]+\}/g) || []).sort().join(',');
  for (const key of Object.keys(a)) {
    assert.ok(String(a[key]).trim().length > 0, `empty ru value for ${key}`);
    assert.ok(String(b[key]).trim().length > 0, `empty en value for ${key}`);
    assert.equal(ph(a[key]), ph(b[key]), `placeholder mismatch for ${key}`);
  }
});

test('perf profiles expose a short name used by labels in all pages', () => {
  for (const lang of [ru, en]) {
    for (const id of ['max', 'balanced', 'normal', 'custom']) {
      const entry = lang.perf && lang.perf[id];
      assert.equal(typeof entry, 'object', `perf.${id} must stay a section object`);
      assert.equal(typeof entry.name, 'string');
      assert.ok(entry.name.length > 0);
      assert.equal(typeof entry.desc, 'string');
      assert.ok(entry.desc.length > 0);
    }
  }
});

test('main i18n resolves nested keys, placeholders and section labels', () => {
  const i18n = require(path.join(ROOT, 'main', 'i18n.js'));
  assert.equal(typeof i18n.t('ru', 'app.name'), 'string');
  assert.equal(typeof i18n.t('ru', 'perf.max'), 'string');
  assert.equal(i18n.t('ru', 'perf.max'), ru.perf.max.name);
  assert.equal(i18n.t('en', 'perf.custom'), en.perf.custom.name);
  assert.equal(i18n.t('ru', 'perf.normal.desc'), ru.perf.normal.desc);
  assert.match(i18n.t('ru', 'newtab.feelsLike', { temp: '-5°C' }), /-5°C/);
  assert.equal(i18n.t('ru', 'definitely.missing.key'), 'definitely.missing.key');
});

test('new tab redesign keys exist', () => {
  const keys = ['bannerSub', 'more', 'navAria', 'monCpu', 'monRam', 'monGpu', 'monNet', 'details', 'openSettings', 'musicOff', 'openService', 'netDown', 'netUp'];
  for (const k of keys) {
    assert.equal(typeof ru.newtab[k], 'string', `ru newtab.${k}`);
    assert.equal(typeof en.newtab[k], 'string', `en newtab.${k}`);
  }
  // Slogans were removed from the brand hero on purpose (only the PELIX wordmark stays).
  for (const lang of [ru, en]) {
    assert.equal(lang.newtab.slogan, undefined);
    assert.equal(lang.splash.slogan, undefined);
  }
});

test('sounds, live wallpapers and window menu keys exist in both locales', () => {
  const keys = [
    'sounds.title', 'sounds.desc', 'sounds.volume', 'sounds.preview', 'sounds.previewEvent', 'sounds.offNote', 'sounds.gameNote',
    'sounds.groups.interface', 'sounds.groups.tabs', 'sounds.groups.notifications', 'sounds.groups.downloads', 'sounds.groups.errors', 'sounds.groups.game',
    'sounds.events.click', 'sounds.events.toggleOn', 'sounds.events.toggleOff', 'sounds.events.tab', 'sounds.events.notify', 'sounds.events.downloadDone', 'sounds.events.error', 'sounds.events.gameOn', 'sounds.events.gameOff',
    'settings.liveWallpapers', 'settings.liveWallpapersDesc', 'settings.liveBadge', 'settings.wpFps', 'settings.wpFpsDesc', 'settings.wpFpsValue',
    'settings.wpLive.eclipse', 'settings.wpLive.mist', 'settings.wpLive.grid', 'settings.wpLive.ash',
    'window.newWindow', 'window.newWindowTitle', 'window.openWindows', 'window.currentWindow', 'window.windowItem',
    'tabs.newTabTitle', 'splash.aria', 'splash.welcomeTitle', 'accounts.title'
  ];
  for (const lang of [ru, en]) {
    for (const k of keys) {
      const v = k.split('.').reduce((a, p) => (a == null ? undefined : a[p]), lang);
      assert.equal(typeof v, 'string', `${k} (${lang === ru ? 'ru' : 'en'})`);
      assert.ok(v.length > 0, `${k} must not be empty`);
    }
  }
});
