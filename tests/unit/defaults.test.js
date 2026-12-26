'use strict';
// Default settings and static integrity checks for the new tab page and the pelix:// internal assets it links.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const { DEFAULT_SETTINGS, DEFAULT_TILES } = require(path.join(ROOT, 'main', 'constants.js'));

test('brand defaults are PELIX', () => {
  assert.equal(DEFAULT_SETTINGS.startup.homepage, 'pelix://newtab');
  assert.equal(DEFAULT_SETTINGS.theme.accent, '#ff2a3d');
});

test('start page defaults fill two rows of six tiles', () => {
  assert.equal(DEFAULT_SETTINGS.startPage.columns, 6);
  assert.equal(DEFAULT_TILES.length, 11, '11 default sites + "Add site" = 12 cards');
  assert.equal(DEFAULT_SETTINGS.startPage.tiles, DEFAULT_TILES);
  const ids = new Set(DEFAULT_TILES.map((t) => t.id));
  assert.equal(ids.size, DEFAULT_TILES.length, 'tile ids must be unique');
  for (const t of DEFAULT_TILES) {
    assert.match(t.url, /^https:\/\//, `tile ${t.id} must use https`);
    assert.ok(t.title && t.title.trim().length > 0, `tile ${t.id} needs a title`);
  }
});

test('newtab.html links only pelix:// resources and every linked file exists', () => {
  const html = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'newtab.html'), 'utf8');
  const refs = [...html.matchAll(/(?:href|src)="pelix:\/\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 5);
  for (const ref of refs) {
    const [host, ...rest] = ref.split('/');
    let file;
    if (host === 'shared') file = path.join(ROOT, 'renderer', 'shared', rest.join('/'));
    else if (host === 'internal') file = path.join(ROOT, 'renderer', 'internal', rest.join('/'));
    else if (host === 'newtab') file = path.join(ROOT, 'renderer', 'internal', rest.join('/'));
    else assert.fail(`unexpected host in newtab.html: ${ref}`);
    assert.ok(fs.existsSync(file), `missing linked resource: ${ref} -> ${file}`);
  }
  assert.ok(refs.includes('internal/internal.css'), 'internal.css must stay referenced through pelix://internal/');
  // Shared CSS must be reachable by the protocol handler: pelix://internal/* is a real branch in protocols.js.
  const protocols = fs.readFileSync(path.join(ROOT, 'main', 'protocols.js'), 'utf8');
  assert.match(protocols, /host === 'internal'/, 'protocols.js must serve pelix://internal/* assets');
});

test('newtab script uses PG.icon (SVG strings) where markup is injected via html:', () => {
  const js = fs.readFileSync(path.join(ROOT, 'renderer', 'internal', 'newtab.js'), 'utf8');
  assert.equal(/html:\s*icon\(/.test(js), false, 'PU.icon returns a DOM node; html: expects a string');
  assert.equal(/\$\{\s*icon\(/.test(js), false, 'template interpolation needs PG.icon string, not PU.icon node');
});

test('internal pages do not pass PU.icon DOM nodes into html: props', () => {
  const dir = path.join(ROOT, 'renderer', 'internal');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.equal(/html:\s*icon\(/.test(src), false, `${f}: html: icon(...) would render [object HTMLSpanElement]`);
    assert.equal(/\$\{\s*icon\(/.test(src), false, `${f}: \${icon(...)} would render [object HTMLSpanElement]`);
  }
});
