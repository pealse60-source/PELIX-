'use strict';
// Extension toolbar action metadata: manifest action/browser_action/page_action parsing and
// the compatibility report (toolbar buttons + default_popup are supported, not "unsupported").
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const { extractActionMeta, analyzeManifest, ExtensionManager } = require(path.join(ROOT, 'main', 'extensions.js'));

test('extractActionMeta ignores manifests without a toolbar action', () => {
  assert.equal(extractActionMeta(null), null);
  assert.equal(extractActionMeta(undefined), null);
  assert.equal(extractActionMeta({}), null);
  assert.equal(extractActionMeta({ name: 'No Action', version: '1.0' }), null);
  assert.equal(extractActionMeta({ action: 'not-an-object' }), null);
  assert.equal(extractActionMeta({ browser_action: null }), null);
});

test('extractActionMeta reads MV3 action, MV2 browser_action and page_action', () => {
  const a = extractActionMeta({
    action: { default_popup: '  popup.html  ', default_title: '  Popup title  ', default_icon: { 16: 'i16.png', 32: 'i32.png' } }
  });
  assert.deepEqual(a, {
    type: 'action', popup: 'popup.html', title: 'Popup title', icon: { 16: 'i16.png', 32: 'i32.png' }
  });

  const b = extractActionMeta({ browser_action: { default_title: 'Legacy' } });
  assert.deepEqual(b, { type: 'browser_action', popup: '', title: 'Legacy', icon: null });

  const c = extractActionMeta({ page_action: { default_popup: '/page.html', default_icon: 'icon.svg' } });
  assert.deepEqual(c, { type: 'page_action', popup: '/page.html', title: '', icon: 'icon.svg' });

  // An action without fields still exposes an (icon-only) button.
  const d = extractActionMeta({ action: {} });
  assert.deepEqual(d, { type: 'action', popup: '', title: '', icon: null });
});

test('extractActionMeta prefers action over browser_action over page_action', () => {
  const manifest = {
    action: { default_popup: 'a.html' },
    browser_action: { default_popup: 'b.html' },
    page_action: { default_popup: 'p.html' }
  };
  assert.equal(extractActionMeta(manifest).popup, 'a.html');
  assert.equal(extractActionMeta({ page_action: { default_popup: 'p.html' }, browser_action: { default_popup: 'b.html' } }).popup, 'b.html');
});

test('analyzeManifest: toolbar action + default_popup no longer marks MV2 as incompatible', () => {
  const report = analyzeManifest({
    manifest_version: 2, name: 'Legacy', version: '1.0',
    permissions: ['storage', 'tabs'],
    browser_action: { default_popup: 'popup.html', default_title: 'Legacy action', default_icon: 'icon.png' }
  });
  assert.equal(report.compatible, true);
  assert.equal(report.partial, false);
  assert.deepEqual(report.unsupported, []);
  assert.deepEqual(report.warnings, [], 'action/popup alone must not produce compatibility warnings');
  assert.deepEqual(report.permissions, ['storage', 'tabs']);
});

test('analyzeManifest: MV3 action is partial support, without the old "action unsupported" warning', () => {
  const report = analyzeManifest({
    manifest_version: 3, name: 'Modern', version: '1.0',
    permissions: ['storage', 'tabs'],
    action: { default_popup: 'popup.html', default_title: 'Modern' }
  });
  assert.equal(report.compatible, false);
  assert.equal(report.partial, true);
  assert.deepEqual(report.unsupported, []);
  assert.ok(report.warnings.some((w) => /Manifest V3/.test(w) && /action/.test(w)), 'MV3 warning should mention action support');
  assert.equal(report.warnings.some((w) => /не поддерживается.*(action|browser_action)/i.test(w)), false);
});

test('analyzeManifest: page_action is shown unconditionally with an honest warning', () => {
  const report = analyzeManifest({ manifest_version: 2, name: 'Page', version: '1.0', page_action: { default_popup: 'p.html' } });
  assert.equal(report.compatible, true);
  assert.ok(report.warnings.some((w) => /page_action/.test(w) && /всегда/.test(w)));
});

test('actionFor builds popup URL and icon data URL, falls back to runtime name and rejects unsafe paths', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pelix-ext-unit-'));
  try {
    const dir = path.join(tmp, 'ext');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(tmp, 'secret.png'), Buffer.from([137, 80, 78, 71]));
    fs.writeFileSync(path.join(dir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
      manifest_version: 2, name: 'X', version: '1.2', browser_action: { default_popup: '/popup.html', default_icon: 'icon.svg' }
    }));
    const mgr = new ExtensionManager({ dir: path.join(tmp, 'data') });
    const rt = { id: 'abcdefghijklmnopabcdefghijklmnop', version: '1.2', name: 'Runtime Name', url: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/', manifest: null };
    const rec = { id: 'r1', name: 'Rec Name', version: '1.2', path: dir, updatedAt: 1, enabled: true };
    // No manifest on the runtime: read from disk. No default_title: runtime name is used.
    let a = mgr.actionFor(rec, rt);
    assert.equal(a.type, 'browser_action');
    assert.equal(a.popupUrl, 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/popup.html');
    assert.equal(a.title, 'Runtime Name');
    assert.match(a.icon, /^data:image\/svg\+xml;base64,/);
    // Explicit title wins; an icon path escaping the extension folder is rejected.
    rt.manifest = { manifest_version: 2, browser_action: { default_title: 'Title', default_popup: 'popup.html', default_icon: { 16: '../secret.png' } } };
    a = mgr.actionFor({ ...rec, updatedAt: 2 }, rt);
    assert.equal(a.title, 'Title');
    assert.equal(a.icon, '');
    assert.equal(a.popupUrl, 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/popup.html');
    // A popup pointing outside the extension's own chrome-extension:// origin yields no popup URL.
    rt.manifest = { manifest_version: 2, browser_action: { default_popup: 'https://example.com/x.html' } };
    a = mgr.actionFor({ ...rec, updatedAt: 3 }, rt);
    assert.equal(a.popup, 'https://example.com/x.html');
    assert.equal(a.popupUrl, '');
    // No action in the manifest → no toolbar button; no runtime → null.
    rt.manifest = { manifest_version: 2, name: 'Plain' };
    assert.equal(mgr.actionFor({ ...rec, updatedAt: 4 }, rt), null);
    assert.equal(mgr.actionFor(rec, null), null);
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {} }
});

test('analyzeManifest: real MV3 limits still warn and stay unsupported', () => {
  const report = analyzeManifest({
    manifest_version: 3, name: 'Block', version: '1.0',
    permissions: ['storage', 'cookies', 'proxy'],
    action: { default_popup: 'popup.html' },
    declarative_net_request: { rule_resources: [] },
    side_panel: { default_path: 'side.html' },
    native_messaging_hosts: ['com.example.host']
  });
  assert.equal(report.compatible, false);
  assert.equal(report.partial, false);
  assert.deepEqual(report.unsupported.sort(), ['cookies', 'proxy']);
  assert.ok(report.warnings.some((w) => /declarativeNetRequest/.test(w)));
  assert.ok(report.warnings.some((w) => /Side Panel/.test(w)));
  assert.ok(report.warnings.some((w) => /Native messaging/.test(w)));
  assert.ok(report.warnings.some((w) => /chrome\.proxy/.test(w)));
  assert.ok(report.warnings.some((w) => /cookies/.test(w)));
});
