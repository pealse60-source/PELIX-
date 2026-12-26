'use strict';
/*
 * PELIX E2E smoke test in real Electron.
 * Launches the app with an isolated userData dir in E2E mode, attaches over the Chrome DevTools Protocol
 * (--remote-debugging-port) and verifies the new tab page, its widgets/interactions and every internal page.
 * Usage: node tests/e2e.js
 */
const { spawn } = require('child_process');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RESULTS = path.join(ROOT, 'test-results');
const USERDATA = path.join(RESULTS, 'e2e-userdata');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const port = srv.address().port; srv.close(() => resolve(port)); });
  });
}
function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => data += c);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch (err) { reject(err); } });
    }).on('error', reject);
  });
}
// PELIX_EXE lets the same suite run against a packaged build: PELIX_EXE=dist\PELIX-win32-x64\PELIX.exe node tests/e2e.js
const PACKAGED = process.env.PELIX_EXE ? path.resolve(ROOT, process.env.PELIX_EXE) : '';
function electronBinary() {
  if (PACKAGED) return PACKAGED;
  try { return require('electron'); } catch (_) {}
  return path.join(ROOT, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
}
function killTree(pid) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      const k = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      k.on('exit', () => resolve()); k.on('error', () => resolve());
    } else { try { process.kill(pid, 'SIGKILL'); } catch (_) {} resolve(); }
  });
}

async function main() {
  fs.mkdirSync(RESULTS, { recursive: true });
  try { fs.rmSync(USERDATA, { recursive: true, force: true }); } catch (_) {}

  // ── Extension fixtures: seed the isolated profile with two unpacked extensions ──
  // (1) action with default_popup + icon; (2) action without popup. Both live outside USERDATA
  // so clicking "remove" in the UI can never delete the checked-in/regenerated fixture sources.
  const EXT_SRC = path.join(RESULTS, 'e2e-ext-src');
  const EXT_PROFILE_ID = 'p-e2e-ext';
  try { fs.rmSync(EXT_SRC, { recursive: true, force: true }); } catch (_) {}
  const popupExtDir = path.join(EXT_SRC, 'popup-ext');
  const plainExtDir = path.join(EXT_SRC, 'plain-ext');
  fs.mkdirSync(popupExtDir, { recursive: true });
  fs.mkdirSync(plainExtDir, { recursive: true });
  // 16x16 solid crimson PNG (same bytes as tests/unit/extensions fixture generator).
  fs.writeFileSync(path.join(popupExtDir, 'icon.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR4nGP4r2X7nxLMMGrAqAGjBgwXAwBrg2Uf5K2KmwAAAABJRU5ErkJggg==', 'base64'));
  fs.writeFileSync(path.join(popupExtDir, 'manifest.json'), JSON.stringify({
    manifest_version: 2, name: 'PELIX E2E Popup', version: '1.0', description: 'E2E fixture: toolbar action with popup',
    permissions: ['tabs'],
    browser_action: { default_title: 'E2E Popup', default_popup: 'popup.html', default_icon: { 16: 'icon.png', 32: 'icon.png' } }
  }, null, 2));
  fs.writeFileSync(path.join(popupExtDir, 'popup.html'), [
    '<!doctype html><html><head><meta charset="utf-8"><title>E2E Popup</title><style>',
    'html,body{margin:0;padding:0;background:#10131a;color:#f2f4f8;font:13px/1.4 sans-serif}',
    '#card{width:280px;height:140px;box-sizing:border-box;padding:12px}',
    '#tab{font-size:11px;word-break:break-all;margin-top:6px}',
    'button{margin-top:8px}',
    '</style></head><body><div id="card"><div id="head">PELIX E2E Popup</div><div id="tab">pending</div><button id="closeBtn" type="button">Close</button></div><script src="popup.js"></script></body></html>'
  ].join('\n'));
  fs.writeFileSync(path.join(popupExtDir, 'popup.js'), [
    '(function () {',
    '  var out = document.getElementById("tab");',
    '  function show(tabs) {',
    '    var t = tabs && tabs[0];',
    '    out.textContent = JSON.stringify({ count: tabs ? tabs.length : 0, active: !!(t && t.active), url: t ? String(t.url || "") : "", title: t ? String(t.title || "") : "", index: t ? t.index : -1, pinned: !!(t && t.pinned) });',
    '  }',
    '  if (window.chrome && chrome.tabs && chrome.tabs.query) chrome.tabs.query({ active: true, currentWindow: true }, show);',
    '  else out.textContent = "no-tabs-api";',
    '  document.getElementById("closeBtn").addEventListener("click", function () { window.close(); });',
    '})();'
  ].join('\n'));
  fs.writeFileSync(path.join(plainExtDir, 'manifest.json'), JSON.stringify({
    manifest_version: 2, name: 'PELIX E2E Plain', version: '1.0', description: 'E2E fixture: toolbar action without popup',
    browser_action: { default_title: 'E2E Plain' }
  }, null, 2));
  const extProfileDir = path.join(USERDATA, 'profiles', EXT_PROFILE_ID);
  fs.mkdirSync(extProfileDir, { recursive: true });
  const seedTime = Date.now();
  const profileMeta = { id: EXT_PROFILE_ID, name: 'E2E', color: '#ff2a3d', createdAt: seedTime };
  fs.writeFileSync(path.join(USERDATA, 'profiles.json'), JSON.stringify({ activeProfileId: EXT_PROFILE_ID, profiles: [profileMeta] }, null, 2));
  fs.writeFileSync(path.join(extProfileDir, 'profile.json'), JSON.stringify(profileMeta, null, 2));
  const extRecord = (id, name, dir, extra) => Object.assign({
    id, cwsId: '', name, version: '1.0', description: '', path: dir, source: 'folder', enabled: true, privateAllowed: false,
    permissions: [], hostPermissions: [], warnings: [], compatible: true, partial: false, optionsPage: '', homepageUrl: '',
    installedAt: seedTime, updatedAt: seedTime
  }, extra || {});
  fs.writeFileSync(path.join(extProfileDir, 'extensions.json'), JSON.stringify({
    installed: [
      extRecord('ext-e2e-popup', 'PELIX E2E Popup', popupExtDir, { permissions: ['tabs'] }),
      extRecord('ext-e2e-plain', 'PELIX E2E Plain', plainExtDir)
    ]
  }, null, 2));

  const port = await freePort();
  // CalculateNativeWinOcclusion makes a covered test window count as hidden, which freezes timers/rAF/animation checks on busy desktops.
  const args = [`--pelix-userdata=${USERDATA}`, '--e2e', '--url=pelix://newtab/', `--remote-debugging-port=${port}`, '--disable-features=CalculateNativeWinOcclusion'];
  // A packaged executable does not take the project directory argument.
  if (!PACKAGED) args.unshift('.');
  const child = spawn(electronBinary(), args, { cwd: PACKAGED ? path.dirname(PACKAGED) : ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += String(d); });
  let ws = null;
  const results = [];
  let failed = 0;
  const check = async (name, fn) => {
    try { await fn(); results.push(`PASS  ${name}`); }
    catch (err) { failed++; results.push(`FAIL  ${name}: ${err && err.message ? err.message : err}`); }
  };

  try {
    let targets = null;
    for (let i = 0; i < 80; i++) {
      try {
        targets = await getJson(`http://127.0.0.1:${port}/json/list`);
        if (targets.some((t) => /pelix:\/\/newtab/.test(t.url))) break;
      } catch (_) {}
      await sleep(250);
    }
    const target = (targets || []).find((t) => /pelix:\/\/newtab/.test(t.url));
    if (!target) throw new Error('newtab target did not appear. stderr: ' + stderr.slice(0, 500));

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let seq = 0; const pending = new Map(); let logs = [];
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id); pending.delete(msg.id);
        if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        logs.push('[exception] ' + ((d.exception && d.exception.description) || d.text));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        logs.push(`[log.error] ${msg.params.entry.text} ${msg.params.entry.url || ''}`);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        logs.push('[console.error] ' + msg.params.args.map((a) => (a.value !== undefined ? a.value : a.description)).join(' '));
      }
    };
    const send = (method, params) => new Promise((resolve, reject) => {
      const id = ++seq;
      // Never let a frozen/hidden renderer hang the whole suite: fail the current step instead.
      const timer = setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        reject(new Error(`CDP ${method} timed out after 30s`));
      }, 30000);
      const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
      pending.set(id, { resolve: done(resolve), reject: done(reject) });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('evaluate failed: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
      return r.result ? r.result.value : undefined;
    };
    const waitFor = async (expression, timeout = 8000) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        if (await evaluate(expression)) return true;
        await sleep(200);
      }
      return false;
    };
    const screenshot = async (name) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(RESULTS, name), Buffer.from(shot.data, 'base64'));
    };
    const navigate = async (url, readyExpr, timeout = 10000) => {
      // Game Mode / occlusion can leave the window hidden; a hidden renderer freezes timers and async page evals.
      try { await send('Page.bringToFront'); } catch (_) {}
      await send('Page.navigate', { url });
      const ok = await waitFor(readyExpr, timeout);
      await sleep(700);
      return ok;
    };

    await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
    // Determinism on a live desktop: the physical mouse keeps moving over the test window and would trigger
    // real drag handlers / eye tracking between synthetic steps. The suite drives the UI only with synthetic
    // (untrusted) events, so trusted pointer/mouse events are swallowed in the capture phase for this tab.
    const blockRealInput = `(() => { const stop = (e) => { if (e.isTrusted) e.stopImmediatePropagation(); }; for (const type of ['pointermove', 'pointerover', 'pointerdown', 'pointerup', 'pointerleave', 'pointercancel', 'mousemove', 'mouseover', 'mousedown', 'mouseup']) window.addEventListener(type, stop, true); })()`;
    await send('Page.addScriptToEvaluateOnNewDocument', { source: blockRealInput });
    await evaluate(blockRealInput);
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(400);

    // ── New tab page ─────────────────────────────────────────────
    await check('newtab loads scripts and renders tiles', async () => {
      assert.ok(await waitFor(`document.querySelectorAll('.nt-tile').length === 12`, 12000), '12 tiles (11 sites + add) did not render');
    });
    await check('newtab stylesheet is applied (6-column grid, styled nav)', async () => {
      const info = await evaluate(`(() => { const g = document.getElementById('ntTiles'); const nav = document.querySelector('.nt-nav-item'); return { cols: getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length, navH: Math.round(nav.getBoundingClientRect().height), width: g.getBoundingClientRect().width, tilesW: document.querySelector('.nt-tile').getBoundingClientRect().width, doc: document.title }; })()`);
      assert.equal(info.cols, 6, 'grid columns');
      assert.ok(info.navH >= 40, 'nav rail items should be styled (height ' + info.navH + ')');
      assert.ok(info.tilesW < info.width / 3, 'tiles should sit in a grid, not a stack');
      assert.match(info.doc, /PELIX/);
    });
    await check('newtab shows no raw "[object" strings', async () => {
      const text = await evaluate(`document.body.innerText`);
      assert.equal(/\[object /.test(text), false, 'found: ' + (text.match(/\[object [^\]]+\]/) || [''])[0]);
      assert.equal(/\[object /.test(await evaluate(`document.getElementById('nt').innerHTML`)), false);
    });
    await check('newtab hero: old PELIX eye restored with official logo face, wordmark and music widget', async () => {
      const info = await evaluate(`(() => {
        const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
        const word = document.querySelector('.nt-wordmark .pelix-word'); const eye = document.querySelector('.nt-eye#ntEye'); const face = document.querySelector('.nt-eye .nt-banner-logo.nt-eye-face');
        const letters = [...document.querySelectorAll('.nt-wordmark .pw-l')].map((g) => {
          const p = g.querySelector('.pw-base'); const m = /url\\("?#([^")]+)"?\\)/.exec(p.getAttribute('stroke') || '');
          const grad = m ? document.getElementById(m[1]) : null;
          return { len: Math.round(p.getTotalLength()), sw: parseFloat(getComputedStyle(p).strokeWidth) || 0, units: grad ? grad.getAttribute('gradientUnits') : '', tag: grad ? grad.tagName.toLowerCase() : '' };
        });
        return { nav: document.querySelectorAll('.nt-nav-item').length, banner: (document.querySelector('.nt-banner-title') || {}).textContent,
          slogan: !!document.querySelector('.nt-banner-slogan'), music: document.getElementById('ntWMusic').innerText,
          widgets: !!document.getElementById('ntWidgets'), mon: !!document.getElementById('ntWMon'), game: !!document.getElementById('ntWGame'),
          svc: document.querySelectorAll('.nt-mu-svc').length, imgs: [...document.querySelectorAll('.nt-brand img')].map((i) => i.complete && i.naturalWidth > 0), wmSvg: !!document.querySelector('#ntWordmark svg'),
          bg: getComputedStyle(document.getElementById('ntBg')).backgroundImage, word: r(word), eye: r(eye), face: r(face),
          faceSrc: face ? face.getAttribute('src') : '', faceOk: !!(face && face.complete && face.naturalWidth > 0),
          faceRadius: face ? face.getBoundingClientRect().width / 2 : 0,
          parts: { tilt: !!document.querySelector('.nt-eye .nt-eye-tilt'), blink: !!document.querySelector('.nt-eye .nt-eye-blink'), iris: !!document.querySelector('.nt-eye .nt-eye-iris'), pupil: !!document.querySelector('.nt-eye .nt-eye-iris .nt-eye-pupil'), glint: !!document.querySelector('.nt-eye .nt-eye-glint'), rings: document.querySelectorAll('.nt-eye .nt-eye-ring').length, orbits: document.querySelectorAll('.nt-eye .nt-eye-orbit i').length, halo: !!document.querySelector('.nt-eye .nt-eye-halo'), rays: !!document.querySelector('.nt-eye .nt-eye-rays') },
          oldEclipse: !!document.querySelector('.nt-eclipse, .nt-ecl-disc'), letters };
      })()`);
      assert.equal(info.nav, 7, 'navigation rail items');
      assert.equal(info.banner, 'PELIX');
      assert.equal(info.widgets, false, 'right widget column must be removed');
      assert.equal(info.mon, false, 'monitor widget must be removed');
      assert.equal(info.game, false, 'game widget must be removed');
      assert.equal(info.slogan, false, 'hero slogan must be gone');
      assert.equal(info.oldEclipse, false, 'the eclipse placeholder must be replaced by the old eye');
      assert.ok(info.eye && info.face && info.word, 'eye, logo face and wordmark must exist');
      assert.equal(info.faceSrc, 'pelix://assets/brand/pelix-logo.png', 'eye face must be the official brand logo');
      assert.equal(info.faceOk, true, 'eye face image must load');
      // No pupil: the bright red centre ball was removed so it no longer hides the logo face.
      assert.deepEqual(info.parts, { tilt: true, blink: true, iris: true, pupil: false, glint: true, rings: 2, orbits: 2, halo: true, rays: true });
      // 1.96× box: rings/rays/orbit wrapper is wider than the --eye face but still modest relative to the hero.
      assert.ok(info.eye.w > info.face.w * 1.8 && info.eye.w < info.face.w * 2.1, `eye box must wrap the 1.96× ring system (eye ${info.eye.w}, face ${info.face.w})`);
      assert.ok(Math.abs((info.eye.y + info.eye.h / 2) - (info.face.y + info.face.h / 2)) <= 2, 'face must be centred in the eye box');
      assert.ok(info.face.bottom <= info.word.top + 8, `eye face must sit above the wordmark (face bottom ${info.face.bottom}, word top ${info.word.top})`);
      assert.ok(Math.abs((info.face.x + info.face.w / 2) - (info.word.x + info.word.w / 2)) <= 2, 'eye and wordmark must be horizontally centred on each other');
      assert.equal(info.letters.length, 5, 'five wordmark letters (P E L I X)');
      // The I is a pure vertical stroke (zero geometry width), so check its paint server instead: every letter
      // must be stroked with a resolvable userSpaceOnUse gradient, otherwise objectBoundingBox collapses the I.
      assert.ok(info.letters.every((l) => l.len > 40 && l.sw > 0 && l.tag === 'lineargradient' && l.units === 'userSpaceOnUse'), 'every letter including I must be painted: ' + JSON.stringify(info.letters));
      assert.match(info.music, /Музыка/);
      assert.equal(info.svc, 4, 'four music service buttons in the empty state');
      assert.ok(info.imgs.length >= 1 && info.imgs.every(Boolean), 'brand images must load');
      assert.equal(info.wmSvg, true, 'vector PELIX wordmark must render');
      assert.match(info.bg, /crimson-abyss\.png/);
    });
    await check('newtab eye: follows cursor (fast iris, slower tilt), dilates on look, wanders when idle and respects no-anim', async () => {
      const r = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const eye = document.getElementById('ntEye'); const iris = eye.querySelector('.nt-eye-iris'); const tilt = eye.querySelector('.nt-eye-tilt');
        const num = (el, v) => parseFloat(el.style.getPropertyValue(v)) || 0;
        const rr = eye.getBoundingClientRect(); const cx = rr.left + rr.width / 2, cy = rr.top + rr.height / 2;
        const move = (x, y) => document.documentElement.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }));
        const wait = async (fn, ms = 1600) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { if (fn()) return true; await sleep(35); } return fn(); };
        const out = {};
        // Cursor far right & slightly below the eye.
        move(cx + 420, cy + 150);
        await wait(() => num(eye, '--ix') > 0.55 && num(eye, '--iy') > 0.15, 1800);
        out.right = { ix: +num(eye, '--ix').toFixed(3), iy: +num(eye, '--iy').toFixed(3), ex: +num(eye, '--ex').toFixed(3), ey: +num(eye, '--ey').toFixed(3), look: +num(eye, '--look').toFixed(3) };
        out.irisTranslate = getComputedStyle(iris).translate; out.tiltRotate = getComputedStyle(tilt).rotate;
        out.irisBoxShadow = getComputedStyle(iris).boxShadow;
        // Cursor far left & above the eye.
        move(cx - 420, cy - 180);
        await wait(() => num(eye, '--ix') < -0.55 && num(eye, '--iy') < -0.15, 1800);
        out.left = { ix: +num(eye, '--ix').toFixed(3), iy: +num(eye, '--iy').toFixed(3) };
        out.irisTranslateLeft = getComputedStyle(iris).translate;
        // Rest the pointer: after EYE_IDLE_MS the eye starts wandering on its own, then settles when cursor moves again.
        await sleep(2300);
        const a1 = { ix: num(eye, '--ix'), iy: num(eye, '--iy') };
        await sleep(420);
        const a2 = { ix: num(eye, '--ix'), iy: num(eye, '--iy') };
        out.idleMoved = Math.hypot(a2.ix - a1.ix, a2.iy - a1.iy) > 0.0008;
        move(cx + 10, cy + 5);
        await sleep(80);
        out.backAim = num(eye, '--ix');
        // Animations off: eye snaps to neutral and stops tracking, no CSS motion.
        document.body.classList.add('no-anim');
        move(cx + 300, cy + 200);
        await sleep(160);
        out.noAnim = { ix: num(eye, '--ix'), iy: num(eye, '--iy'), ex: num(eye, '--ex'), ey: num(eye, '--ey') };
        out.noAnimTranslate = getComputedStyle(iris).translate; out.noAnimTilt = getComputedStyle(tilt).translate;
        document.body.classList.remove('no-anim');
        return out;
      })()`);
      assert.ok(r.right.ix > 0.55 && r.right.iy > 0.15, 'iris must dart toward a cursor on the right/below: ' + JSON.stringify(r.right));
      assert.ok(r.right.ex > 0.2 && r.right.ey > 0.05, 'tilt/rings follow the cursor too: ' + JSON.stringify(r.right));
      assert.ok(r.right.ex < r.right.ix + 0.2, 'outer tilt lags behind the fast iris');
      assert.ok(r.right.look > 0.15, 'pupil dilation variable --look must be published: ' + r.right.look);
      assert.match(r.irisTranslate, /-?\d+(\.\d+)?px -?\d+(\.\d+)?px/, 'iris must be translated by the tracking vars: ' + r.irisTranslate);
      assert.match(r.tiltRotate, /-?\d+(\.\d+)?deg/, 'outer eye must rotate with vertical tracking: ' + r.tiltRotate);
      assert.match(r.irisBoxShadow, /px/, 'iris glow renders');
      assert.ok(r.left.ix < -0.55 && r.left.iy < -0.15, 'iris must follow a cursor on the left/above: ' + JSON.stringify(r.left));
      assert.match(r.irisTranslateLeft, /^-/, 'iris translate must flip negative on the left: ' + r.irisTranslateLeft);
      assert.equal(r.idleMoved, true, 'after resting, the eye must wander on its own');
      assert.ok(Math.abs(r.backAim) < 0.3, 'moving the cursor again must re-aim the eye near the pointer: ' + r.backAim);
      assert.ok(Math.abs(r.noAnim.ix) < 0.001 && Math.abs(r.noAnim.ex) < 0.001, 'no-anim must neutralise tracking: ' + JSON.stringify(r.noAnim));
      assert.ok(/none|0px 0px/.test(r.noAnimTranslate), 'no-anim must drop iris translate: ' + r.noAnimTranslate);
    });
    await check('newtab interactions: more menu, engine picker, tile dialog', async () => {
      const r = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const q = (s) => document.querySelector(s);
        const qa = (s) => [...document.querySelectorAll(s)];
        const out = {};
        q('#ntNavMore').click(); await sleep(120);
        out.moreOpen = !q('#ntMoreMenu').hidden; out.moreItems = qa('#ntMoreMenu .nt-menu-item').length;
        const mr = q('#ntMoreMenu').getBoundingClientRect(); out.menuInView = mr.right <= innerWidth && mr.bottom <= innerHeight && mr.height > 40;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(100);
        out.moreClosed = q('#ntMoreMenu').hidden;
        q('#ntEngSel').click(); await sleep(100);
        out.engOpen = !q('#ntEngMenu').hidden; out.engOptions = qa('#ntEngMenu .nt-engopt').map((e) => e.textContent.trim());
        const eo = qa('#ntEngMenu .nt-engopt')[1]; const eb = eo.getBoundingClientRect(); const eAt = document.elementFromPoint(eb.x + eb.width / 2, eb.y + eb.height / 2);
        out.engHittable = !!(eAt && eAt.closest('.nt-engopt') === eo);
        eo.click(); await sleep(100);
        out.engPicked = q('#ntEngSel').textContent.trim();
        q('#ntEngSel').click(); await sleep(80); qa('#ntEngMenu .nt-engopt')[0].click(); await sleep(80);
        q('.nt-tile-add').click(); await sleep(150);
        out.tileDialog = !!q('.modal.prompt-form'); out.tileFields = qa('.modal.prompt-form .field').length;
        qa('.modal.prompt-form .actions .btn')[0].click(); await sleep(120);
        out.tileDialogClosed = !q('.modal.prompt-form');
        return out;
      })()`);
      assert.equal(r.moreOpen, true); assert.equal(r.moreItems, 5); assert.equal(r.menuInView, true); assert.equal(r.moreClosed, true);
      assert.equal(r.engOpen, true); assert.ok(r.engOptions.length >= 4); assert.equal(r.engHittable, true, 'engine menu options must be on top (not covered by tiles)'); assert.notEqual(r.engPicked, 'Google');
      assert.equal(r.tileDialog, true); assert.equal(r.tileFields, 2); assert.equal(r.tileDialogClosed, true);
    });
    await check('interface sounds are wired to settings (play, mute, module gate)', async () => {
      const r = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const call = (m, p) => window.pelix.call(m, p);
        const snd = window.PGSounds; const out = {};
        out.has = !!snd; if (!snd) return out;
        out.events = Object.keys(snd.EVENTS).length;
        out.base = snd.BASE;
        out.playOn = snd.play('click');
        out.snapOn = snd.snapshot();
        const bad = await call('settings.set', { path: 'sounds.enabled', value: false }); await sleep(400);
        out.saved = !!(bad && bad.ok);
        out.snapMuted = snd.snapshot(); out.playMuted = snd.play('click'); out.previewWhileMuted = typeof snd.preview('click');
        await call('settings.set', { path: 'sounds.enabled', value: true }); await sleep(400);
        await call('settings.set', { path: 'sounds.groups.tabs', value: false }); await sleep(400);
        out.playTabOff = snd.play('tab'); out.playClickOn = snd.play('click');
        await call('settings.set', { path: 'sounds.groups.tabs', value: true }); await sleep(400);
        await call('settings.set', { path: 'modules.sounds', value: false }); await sleep(400);
        out.playModuleOff = snd.play('click'); out.snapModuleOff = snd.snapshot();
        await call('settings.set', { path: 'modules.sounds', value: true }); await sleep(400);
        out.playBack = snd.play('click');
        return out;
      })()`);
      assert.equal(r.has, true, 'PGSounds must be loaded on the new tab');
      assert.equal(r.events, 9, 'nine interface sound events');
      assert.equal(r.base, 'pelix://assets/sounds/');
      assert.equal(r.playOn, true);
      assert.equal(r.snapOn.enabled, true);
      assert.equal(r.snapOn.moduleOn, true);
      assert.equal(r.playMuted, false, 'master switch mutes playback');
      assert.equal(r.snapMuted.enabled, false);
      assert.equal(r.playTabOff, false, 'per-group switch mutes the tabs group');
      assert.equal(r.playClickOn, true, 'other groups keep playing');
      assert.equal(r.playModuleOff, false, 'sounds module off mutes playback');
      assert.equal(r.snapModuleOff.moduleOn, false);
      assert.equal(r.playBack, true);
    });
    await check('live wallpaper renders, animates and pauses in Game Mode', async () => {
      await send('Page.bringToFront'); // Game Mode may have minimized the window during the previous check
      await sleep(300);
      const r = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const call = (m, p) => window.pelix.call(m, p);
        const out = { vis: document.visibilityState };
        await call('settings.set', { path: 'startPage.wallpaper.type', value: 'live' });
        await call('settings.set', { path: 'startPage.wallpaper.value', value: 'grid' });
        await call('settings.set', { path: 'startPage.wallpaper.fps', value: 60 });
        await sleep(1200);
        const cv = document.querySelector('#ntBg canvas.nt-live');
        out.hasCanvas = !!cv; out.bgOn = document.getElementById('ntBg').classList.contains('on');
        if (!cv) return out;
        const g = cv.getContext('2d');
        const w = cv.width, h = cv.height;
        const sample = () => { const d = g.getImageData(Math.floor(w * 0.25), Math.floor(h * 0.6), Math.min(80, w), Math.min(80, h)).data; return Array.from(d); };
        const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++; return n; };
        out.w = w; out.h = h;
        const a = sample(); await sleep(420); const b = sample();
        out.animating = diff(a, b);
        out.bgImage = getComputedStyle(document.getElementById('ntBg')).backgroundImage;
        const on = await call('game.setManual', { active: true }); await sleep(900);
        out.gameOn = !!(on && on.ok);
        const c = sample(); await sleep(420); const d = sample();
        out.pausedInGame = diff(c, d);
        await call('game.setManual', { active: false }); await sleep(700);
        const e = sample(); await sleep(420); const f = sample();
        out.resumed = diff(e, f);
        // Hidden tab (module off) removes the canvas entirely.
        await call('settings.set', { path: 'modules.wallpaper', value: false }); await sleep(500);
        out.canvasWhenModuleOff = !!document.querySelector('#ntBg canvas.nt-live');
        await call('settings.set', { path: 'modules.wallpaper', value: true });
        await call('settings.set', { path: 'startPage.wallpaper.fps', value: 30 });
        await call('settings.set', { path: 'startPage.wallpaper.type', value: 'builtin' });
        await call('settings.set', { path: 'startPage.wallpaper.value', value: 'crimson-abyss' });
        await sleep(700);
        out.restoredCanvas = !!document.querySelector('#ntBg canvas.nt-live');
        out.restoredBg = getComputedStyle(document.getElementById('ntBg')).backgroundImage;
        return out;
      })()`);
      assert.equal(r.vis, 'visible', 'new tab must be visible while checking animation');
      assert.equal(r.hasCanvas, true, 'live wallpaper canvas must render');
      assert.equal(r.bgOn, true);
      assert.ok(r.w > 400 && r.h > 300, `canvas must size to the viewport (${r.w}x${r.h})`);
      assert.ok(r.animating > 10, 'live wallpaper frames must advance (' + r.animating + ' sampled pixels changed)');
      assert.equal(r.bgImage, 'none', 'no static image underneath the live canvas');
      assert.ok(r.pausedInGame === 0, 'live wallpaper must pause in Game Mode (changed ' + r.pausedInGame + ')');
      assert.ok(r.resumed > 10, 'live wallpaper must resume after Game Mode (' + r.resumed + ')');
      assert.equal(r.canvasWhenModuleOff, false, 'wallpaper module off removes the live canvas');
      assert.equal(r.restoredCanvas, false);
      assert.match(r.restoredBg, /crimson-abyss\.png/);
    });
    await check('newtab loads without console errors or failed requests', async () => {
      assert.deepEqual(logs, []);
    });
    await screenshot('newtab.png');

    // ── Internal pages ───────────────────────────────────────────
    const pages = [
      ['settings', /Настройки/, 'Настройки — PELIX'],
      ['history', /История/, 'История — PELIX'],
      ['bookmarks', /Закладки/, 'Закладки — PELIX'],
      ['downloads', /Загрузки/, 'Загрузки — PELIX'],
      ['passwords', /парол/, 'Пароли — PELIX'],
      ['blocked', /заблокирован/, 'Опасный сайт заблокирован — PELIX'],
      ['error', /Не удалось открыть/, 'Не удалось открыть страницу — PELIX']
    ];
    for (const [pg, textRe, title] of pages) {
      await check(`internal page pelix://${pg}/ renders styled and error-free`, async () => {
        logs = [];
        await navigate(`pelix://${pg}/`, `location.href.startsWith('pelix://${pg}/') && document.body && document.body.innerText.length > 20`, 10000);
        const info = await evaluate(`(() => ({ title: document.title, text: document.body.innerText.replace(/\\s+/g, ' ').trim(), bg: getComputedStyle(document.body).backgroundColor, sheets: document.styleSheets.length, nav: document.querySelectorAll('.side-nav a').length, html: document.getElementById('page') ? document.getElementById('page').innerHTML : document.body.innerHTML }))()`);
        assert.equal(info.title, title);
        assert.ok(textRe.test(info.text), `expected ${textRe} in page text: ${info.text.slice(0, 120)}`);
        assert.equal(info.bg, 'rgb(7, 7, 10)', 'internal stylesheet must be applied');
        assert.ok(info.sheets >= 2);
        assert.equal(/\[object /.test(info.text) || /\[object /.test(info.html), false, 'raw [object ...] rendered');
        assert.deepEqual(logs, []);
        if (pg === 'settings') await screenshot('settings.png');
      });
    }
    await check('settings: live wallpaper gallery animates and sound previews work', async () => {
      logs = [];
      await send('Page.bringToFront').catch(() => {});
      await navigate('pelix://settings/#appearance', `location.hash.includes('appearance') && document.querySelectorAll('canvas.wp-live-cv').length === 4`, 10000);
      const live = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const out = {}; const grid = document.querySelector('.wp-live-grid');
        if (!grid) return out;
        grid.scrollIntoView({ block: 'center' }); await sleep(700);
        const cvs = [...document.querySelectorAll('canvas.wp-live-cv')];
        out.n = cvs.length; out.scenes = cvs.map((c) => c.getAttribute('data-live-scene'));
        out.badges = [...document.querySelectorAll('.wp-live-grid .wp-live-badge')].map((b) => b.textContent.trim());
        out.sized = cvs.map((c) => c.width > 40 && c.height > 30);
        const c = cvs[0]; const g = c.getContext('2d');
        const w = c.width, h = c.height;
        const pix = () => Array.from(g.getImageData(0, 0, w, h).data);
        const sum = (d) => { let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s; };
        const d1 = pix(); out.nonBlank = sum(d1) > w * h * 12; await sleep(520); const d2 = pix();
        let diff = 0; for (let i = 0; i < d1.length; i += 16) if (d1[i] !== d2[i]) diff++;
        out.moving = diff;
        out.fpsOptions = [...document.querySelectorAll('select')].some((s) => [...s.options].map((o) => o.value).join(',') === '30,60');
        return out;
      })()`);
      assert.equal(live.n, 4, 'four live wallpaper previews');
      assert.deepEqual(live.scenes, ['eclipse', 'mist', 'grid', 'ash']);
      assert.ok(live.badges.length === 4 && live.badges.every((b) => /LIVE/i.test(b)), 'LIVE badges: ' + live.badges.join(','));
      assert.ok(live.sized.every(Boolean), 'preview canvases must have a real size');
      assert.equal(live.nonBlank, true, 'preview canvas must be painted');
      assert.ok(live.moving > 5, 'gallery preview must animate (' + live.moving + ' sampled bytes changed)');
      assert.equal(live.fpsOptions, true, 'FPS select with 30/60 options');
      // Switch section inside the already loaded settings document (a second Page.navigate with a hash races the reload).
      await evaluate(`location.hash = '#modules'`);
      assert.ok(await waitFor(`location.hash.includes('modules') && document.querySelectorAll('.snd-prev').length === 9`, 10000), 'sounds card did not render in #modules');
      await sleep(400);
      const snd = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const out = {}; const btns = [...document.querySelectorAll('.snd-prev')];
        out.n = btns.length; out.enabled = btns.every((b) => !b.disabled);
        out.labels = btns.map((b) => b.textContent.trim()).slice(0, 3);
        out.before = window.PGSounds.snapshot();
        out.preview = window.PGSounds.preview('click');
        if (btns[0]) btns[0].click(); await sleep(150);
        const sw = [...document.querySelectorAll('.setting .switch input')];
        out.switches = sw.length;
        return out;
      })()`);
      assert.equal(snd.n, 9, 'nine preview buttons');
      assert.equal(snd.enabled, true);
      assert.equal(snd.preview, true, 'preview bypasses the master switch/group filters');
      assert.ok(snd.switches >= 10, 'sound and module switches rendered (' + snd.switches + ')');
      assert.deepEqual(logs, []);
    });
    await check('navigating back to newtab works', async () => {
      logs = [];
      await navigate('pelix://newtab/', `!!document.getElementById('ntNav') && document.querySelectorAll('.nt-tile').length === 12`, 12000);
      assert.ok(await waitFor(`document.querySelectorAll('.nt-nav-item').length === 7`));
      await screenshot('newtab-after-pages.png');
      assert.deepEqual(logs, []);
    });

    // ── New tab rail customization ────────────────────────────────
    await check('newtab rail: layout IPC reorders, resizes, hides and resets buttons', async () => {
      const saved = await evaluate(`window.pelix.call('newtab.layout', { main: ['history', 'bookmarks', 'downloads', 'newtab'], foot: ['settings', 'passwords', 'more'], sizes: { newtab: 60, settings: 10, more: 99, bogus: 50 }, size: 20 })`);
      assert.equal(saved.ok, true);
      assert.deepEqual(saved.layout.main, ['history', 'bookmarks', 'downloads', 'newtab']);
      assert.deepEqual(saved.layout.foot, ['settings', 'passwords', 'more']);
      assert.deepEqual(saved.layout.sizes, { newtab: 60, settings: 32, more: 64 });
      assert.equal(saved.layout.size, 32);
      assert.equal(saved.layout.version, 1);
      assert.ok(await waitFor(`(() => { const a = [...document.querySelectorAll('.nt-nav-items [data-nt-id]')].map((e) => e.getAttribute('data-nt-id')); const f = [...document.querySelectorAll('.nt-nav-foot [data-nt-id]')].map((e) => e.getAttribute('data-nt-id')); return a.join() === 'history,bookmarks,downloads,newtab' && f.join() === 'settings,passwords,more'; })()`, 6000), 'new tab rail did not follow the saved layout');
      const info = await evaluate(`(() => { const w = (id) => Math.round(document.querySelector('#ntNav [data-nt-id="' + id + '"]').getBoundingClientRect().width); const a = [...document.querySelectorAll('.nt-nav-items [data-nt-id]')].map((e) => e.getAttribute('data-nt-id')); return { history: w('history'), newtab: w('newtab'), downloads: w('downloads'), settings: w('settings'), more: w('more'), domMain: a }; })()`);
      assert.equal(info.newtab, 60, 'per-button size applies to the rail button');
      assert.equal(info.downloads, 32, 'global rail size applies to buttons without a custom size');
      assert.equal(info.more, 64, 'per-button size is clamped to 64 px');
      assert.equal(info.settings, 32, 'per-button size is clamped to 32 px');
      const y = await evaluate(`(() => { const m = document.querySelector('#ntNav [data-nt-id="history"]').getBoundingClientRect(); const h = document.querySelector('#ntNav [data-nt-id="newtab"]').getBoundingClientRect(); return { mTop: Math.round(m.top), hTop: Math.round(h.top) }; })()`);
      assert.ok(y.mTop < y.hTop, 'rail buttons must follow layout order vertically');
      const st = await evaluate(`window.pelix.call('state.get')`);
      assert.deepEqual(st.state.settings.layout.newtabMain, ['history', 'bookmarks', 'downloads', 'newtab']);
      assert.deepEqual(st.state.settings.layout.newtabFoot, ['settings', 'passwords', 'more']);
      assert.deepEqual(st.state.settings.layout.newtabSizes, { newtab: 60, settings: 32, more: 64 });
      assert.equal(st.state.settings.layout.newtabSize, 32);
      const reset = await evaluate(`window.pelix.call('newtab.layout', { reset: true })`);
      assert.deepEqual(reset.layout.main, ['newtab', 'history', 'bookmarks', 'downloads', 'passwords']);
      assert.deepEqual(reset.layout.foot, ['settings', 'more']);
      assert.deepEqual(reset.layout.sizes, {});
      assert.equal(reset.layout.size, 44);
      assert.ok(await waitFor(`document.querySelectorAll('.nt-nav-items [data-nt-id]').length === 5 && document.querySelectorAll('.nt-nav-foot [data-nt-id]').length === 2 && Math.round(document.querySelector('#ntNav [data-nt-id="newtab"]').getBoundingClientRect().width) === 44`, 6000), 'new tab rail did not reset to defaults');
    });

    await check('newtab rail: edit mode selects, resizes, hides, adds, drags, resizes by grip and resets', async () => {
      const r = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const q = (s) => document.querySelector(s); const qa = (s) => [...document.querySelectorAll(s)];
        const out = {};
        q('#ntNavMore').click(); await sleep(120);
        out.menuEdit = !!q('#ntMoreMenu [data-nt-menu="edit"]');
        q('#ntMoreMenu [data-nt-menu="edit"]').click(); await sleep(200);
        out.editBar = !q('#ntEditBar').hidden; out.editing = q('#nt').classList.contains('nt-editing');
        out.xCount = qa('#ntNav .nte-x').length; out.gripCount = qa('#ntNav .nte-grip').length;
        out.toggles = qa('#ntEditBar [data-nte="block"]').map((b) => b.getAttribute('data-block'));
        q('#ntNav [data-nt-id="history"]').click(); await sleep(150);
        out.sel = qa('#ntNav .nte-item.sel').map((e) => e.getAttribute('data-nt-id'));
        out.selInfoBefore = (q('.nte-selinfo') || {}).textContent || '';
        q('#ntEditBar [data-nte="size-inc"]').click();
        for (let i = 0; i < 30; i++) { await sleep(80); if (Math.round(q('#ntNav [data-nt-id="history"]').getBoundingClientRect().width) === 45) break; }
        out.historyW = Math.round(q('#ntNav [data-nt-id="history"]').getBoundingClientRect().width);
        q('#ntEditBar [data-nte="hide-sel"]').click();
        for (let i = 0; i < 30; i++) { await sleep(80); if (!q('#ntNav [data-nt-id="history"]')) break; }
        out.mainAfterHide = qa('.nt-nav-items [data-nt-id]').map((e) => e.getAttribute('data-nt-id'));
        out.addHasHistory = !!q('#ntEditBar [data-nte="add"][data-nt-id="history"]');
        q('#ntEditBar [data-nte="add"][data-nt-id="history"]').click();
        for (let i = 0; i < 30; i++) { await sleep(80); if (q('#ntNav [data-nt-id="history"]')) break; }
        out.mainAfterAdd = qa('.nt-nav-items [data-nt-id]').map((e) => e.getAttribute('data-nt-id'));
        // Drag "newtab" below "bookmarks" inside the main zone.
        const dt = new DataTransfer();
        const dragEl = q('#ntNav [data-nt-id="newtab"]'); const target = q('#ntNav [data-nt-id="bookmarks"]');
        dragEl.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
        const tr = target.getBoundingClientRect();
        const tx = tr.left + tr.width / 2, ty = tr.bottom - 3;
        target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: tx, clientY: ty }));
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: tx, clientY: ty }));
        for (let i = 0; i < 30; i++) { await sleep(100); const ids = qa('.nt-nav-items [data-nt-id]').map((e) => e.getAttribute('data-nt-id')); if (ids[0] === 'bookmarks' && ids[1] === 'newtab') break; }
        out.mainAfterDrag = qa('.nt-nav-items [data-nt-id]').map((e) => e.getAttribute('data-nt-id'));
        // Drag "more" from the foot zone into the main zone before "downloads".
        const dt2 = new DataTransfer();
        const moreEl = q('#ntNav [data-nt-id="more"]'); const dl = q('#ntNav [data-nt-id="downloads"]');
        moreEl.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt2 }));
        const dr = dl.getBoundingClientRect();
        const dx = dr.left + dr.width / 2, dy = dr.top + 3;
        dl.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt2, clientX: dx, clientY: dy }));
        dl.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt2, clientX: dx, clientY: dy }));
        for (let i = 0; i < 30; i++) { await sleep(100); const ids = qa('.nt-nav-items [data-nt-id]').map((e) => e.getAttribute('data-nt-id')); if (ids[2] === 'more') break; }
        out.mainAfterCross = qa('.nt-nav-items [data-nt-id]').map((e) => e.getAttribute('data-nt-id'));
        out.footAfterCross = qa('.nt-nav-foot [data-nt-id]').map((e) => e.getAttribute('data-nt-id'));
        // Resize "downloads" with the corner grip up to the 64 px clamp.
        const grip = q('#ntNav [data-nt-id="downloads"] .nte-grip');
        const gr = grip.getBoundingClientRect(); const sx = gr.left + 4, sy = gr.top + 4;
        grip.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: sx, clientY: sy }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: sx + 60, clientY: sy + 60 }));
        await sleep(120);
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: sx + 60, clientY: sy + 60 }));
        for (let i = 0; i < 30; i++) { await sleep(100); if (Math.round(q('#ntNav [data-nt-id="downloads"]').getBoundingClientRect().width) === 64) break; }
        out.downloadsW = Math.round(q('#ntNav [data-nt-id="downloads"]').getBoundingClientRect().width);
        await sleep(250);
        const st = await window.pelix.call('state.get');
        out.layout = st.state.settings.layout;
        q('#ntEditBar [data-nte="reset"]').click();
        for (let i = 0; i < 30; i++) { await sleep(100); const f = qa('.nt-nav-foot [data-nt-id]').map((e) => e.getAttribute('data-nt-id')); if (f.join() === 'settings,more') break; }
        out.resetMain = qa('.nt-nav-items [data-nt-id]').map((e) => e.getAttribute('data-nt-id'));
        out.resetFoot = qa('.nt-nav-foot [data-nt-id]').map((e) => e.getAttribute('data-nt-id'));
        out.resetW = Math.round(q('#ntNav [data-nt-id="newtab"]').getBoundingClientRect().width);
        out.stillEditing = !q('#ntEditBar').hidden;
        q('#ntEditBar [data-nte="done"]').click(); await sleep(250);
        out.afterDone = { editing: q('#nt').classList.contains('nt-editing'), barHidden: q('#ntEditBar').hidden, xCount: qa('#ntNav .nte-x').length, gripCount: qa('#ntNav .nte-grip').length };
        return out;
      })()`);
      assert.equal(r.menuEdit, true, 'More menu must offer the edit entry');
      assert.equal(r.editBar, true); assert.equal(r.editing, true);
      assert.equal(r.xCount, 7, 'hide handles for all 7 rail buttons');
      assert.equal(r.gripCount, 7, 'resize grips for all 7 rail buttons');
      assert.deepEqual(r.toggles, ['showClock', 'showDate', 'showWeather', 'showWorkspaces', 'showBanner', 'showSearch', 'showMusic', 'showTop', 'showAddTile']);
      assert.deepEqual(r.sel, ['history']);
      assert.match(r.selInfoBefore, /44/);
      assert.equal(r.historyW, 45, '+ button bumps the selected rail button by 1 px');
      assert.deepEqual(r.mainAfterHide, ['newtab', 'bookmarks', 'downloads', 'passwords']);
      assert.equal(r.addHasHistory, true);
      assert.deepEqual(r.mainAfterAdd, ['newtab', 'bookmarks', 'downloads', 'passwords', 'history']);
      assert.deepEqual(r.mainAfterDrag, ['bookmarks', 'newtab', 'downloads', 'passwords', 'history']);
      assert.deepEqual(r.mainAfterCross, ['bookmarks', 'newtab', 'more', 'downloads', 'passwords', 'history']);
      assert.deepEqual(r.footAfterCross, ['settings']);
      assert.equal(r.downloadsW, 64, 'grip resizes up to the 64 px clamp');
      assert.deepEqual(r.layout.newtabMain, ['bookmarks', 'newtab', 'more', 'downloads', 'passwords', 'history']);
      assert.deepEqual(r.layout.newtabFoot, ['settings']);
      assert.deepEqual(r.layout.newtabSizes, { history: 45, downloads: 64 });
      assert.equal(r.layout.newtabSize, 44);
      assert.deepEqual(r.resetMain, ['newtab', 'history', 'bookmarks', 'downloads', 'passwords']);
      assert.deepEqual(r.resetFoot, ['settings', 'more']);
      assert.equal(r.resetW, 44);
      assert.equal(r.stillEditing, true, 'reset keeps the edit bar open');
      assert.equal(r.afterDone.editing, false);
      assert.equal(r.afterDone.barHidden, true);
      assert.equal(r.afterDone.xCount, 0);
      assert.equal(r.afterDone.gripCount, 0);
      assert.deepEqual(logs, []);
    });

    await check('newtab rail: ?edit=1 opens edit mode and Escape closes it', async () => {
      await navigate('pelix://newtab/?edit=1', `location.search === '?edit=1' && !!document.getElementById('ntNav') && document.querySelectorAll('.nt-tile').length === 12`, 12000);
      assert.ok(await waitFor(`!document.getElementById('ntEditBar').hidden && document.getElementById('nt').classList.contains('nt-editing') && document.querySelectorAll('#ntNav .nte-grip').length === 7`), '?edit=1 must open edit mode');
      await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      assert.ok(await waitFor(`document.getElementById('ntEditBar').hidden && !document.getElementById('nt').classList.contains('nt-editing') && document.querySelectorAll('#ntNav .nte-grip').length === 0`), 'Escape must close edit mode');
      await navigate('pelix://newtab/', `!!document.getElementById('ntNav') && document.querySelectorAll('.nt-tile').length === 12`, 12000);
      assert.deepEqual(logs, []);
    });

    // ── New tab free-form objects (drag / resize every widget) ─────────────────
    await check('newtab objects: edit mode drags, resizes, scales and resets free layout', async () => {
      const r = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const q = (s) => document.querySelector(s); const qa = (s) => [...document.querySelectorAll(s)];
        const pe = (type, x, y, id) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y, pointerId: id, isPrimary: true });
        const stateFree = async () => { const st = await window.pelix.call('state.get'); return (st.state.settings.layout && st.state.settings.layout.newtabFree) || {}; };
        const waitFree = async (fn, ms = 2500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = await stateFree(); if (fn(f)) return f; await sleep(80); } return await stateFree(); };
        const boxOf = (key) => q('#ntFreeLayer .nt-free-box[data-key="' + key + '"]');
        const out = {};
        q('#ntNavMore').click(); await sleep(120);
        q('#ntMoreMenu [data-nt-menu="edit"]').click(); await sleep(300);
        out.editing = q('#nt').classList.contains('nt-editing');
        out.layerVisible = !q('#ntFreeLayer').hidden;
        out.boxKeys = qa('#ntFreeLayer .nt-free-box').map((b) => b.dataset.key);
        out.clockBox = !!boxOf('clock'); out.searchBox = !!boxOf('search'); out.musicBox = !!boxOf('music');
        out.wordmarkBox = !!boxOf('wordmark'); out.eyeBox = !!boxOf('eye'); out.tileBox = !!boxOf('tile:tile-youtube'); out.addBox = !!boxOf('tile-add'); out.topBox = !!boxOf('top');

        // Drag the clock by (+60, +40).
        const clock = q('#ntClock'); const cr0 = clock.getBoundingClientRect();
        let bb = boxOf('clock').getBoundingClientRect(); let sx = bb.left + bb.width / 2, sy = bb.top + bb.height / 2;
        boxOf('clock').dispatchEvent(pe('pointerdown', sx, sy, 11));
        await sleep(60);
        window.dispatchEvent(pe('pointermove', sx + 60, sy + 40, 11));
        await sleep(80);
        window.dispatchEvent(pe('pointerup', sx + 60, sy + 40, 11));
        let fr = await waitFree((f) => f.clock && Math.round(f.clock.x) === 60 && Math.round(f.clock.y) === 40);
        await sleep(180);
        const cr1 = clock.getBoundingClientRect();
        out.clockEntry = fr.clock || null;
        out.clockTransform = getComputedStyle(clock).transform;
        out.clockStyle = clock.style.getPropertyValue('transform');
        out.clockDx = Math.round(cr1.left - cr0.left); out.clockDy = Math.round(cr1.top - cr0.top);
        const bb2 = boxOf('clock').getBoundingClientRect();
        out.clockBoxDx = Math.round(bb2.left - bb.left); out.clockBoxDy = Math.round(bb2.top - bb.top);

        // Resize the search block with its corner handle (wider by ~100 px).
        const search = q('.nt-search-wrap'); const sr0 = search.getBoundingClientRect();
        bb = boxOf('search').getBoundingClientRect();
        const handle = boxOf('search').querySelector('.nt-free-resize'); const hr = handle.getBoundingClientRect();
        const hx = hr.left + hr.width / 2, hy = hr.top + hr.height / 2;
        handle.dispatchEvent(pe('pointerdown', hx, hy, 12));
        await sleep(60);
        window.dispatchEvent(pe('pointermove', hx + 100, hy + 8, 12));
        await sleep(80);
        window.dispatchEvent(pe('pointerup', hx + 100, hy + 8, 12));
        fr = await waitFree((f) => f.search && f.search.s > 1.05);
        await sleep(180);
        const sr1 = search.getBoundingClientRect();
        out.searchEntry = fr.search || null;
        out.searchWidthBefore = Math.round(sr0.width); out.searchWidthAfter = Math.round(sr1.width);
        out.searchRatio = Number((sr1.width / sr0.width).toFixed(3));
        out.searchStyle = search.style.getPropertyValue('transform');

        // Drag the YouTube tile by (-24, +16) and bump its scale with the edit bar + button.
        const tile = q('.nt-tile[data-tile-id="tile-youtube"]'); const tr0 = tile.getBoundingClientRect();
        bb = boxOf('tile:tile-youtube').getBoundingClientRect(); sx = bb.left + bb.width / 2; sy = bb.top + bb.height / 2;
        boxOf('tile:tile-youtube').dispatchEvent(pe('pointerdown', sx, sy, 13));
        await sleep(60);
        window.dispatchEvent(pe('pointermove', sx - 24, sy + 16, 13));
        await sleep(80);
        window.dispatchEvent(pe('pointerup', sx - 24, sy + 16, 13));
        fr = await waitFree((f) => f['tile:tile-youtube'] && f['tile:tile-youtube'].x === -24 && f['tile:tile-youtube'].y === 16);
        await sleep(180);
        const tr1 = tile.getBoundingClientRect();
        out.tileEntry = fr['tile:tile-youtube'] || null;
        out.tileDx = Math.round(tr1.left - tr0.left); out.tileDy = Math.round(tr1.top - tr0.top);
        const incBtn = q('#ntFreeHud [data-nte="free-inc"]');
        out.incVisible = !!incBtn; out.selInfo = (q('#ntFreeHud .nte-selinfo') || {}).textContent || '';
        incBtn.click();
        fr = await waitFree((f) => f['tile:tile-youtube'] && Math.abs(f['tile:tile-youtube'].s - 1.05) < 0.001);
        await sleep(160);
        out.tileScaled = fr['tile:tile-youtube'] || null;
        out.tileStyleScaled = tile.style.getPropertyValue('transform');

        // Select the clock again and reset just that object.
        bb = boxOf('clock').getBoundingClientRect(); sx = bb.left + bb.width / 2; sy = bb.top + bb.height / 2;
        boxOf('clock').dispatchEvent(pe('pointerdown', sx, sy, 14));
        window.dispatchEvent(pe('pointerup', sx, sy, 14));
        await sleep(180);
        out.clockSelInfo = (q('#ntFreeHud .nte-selinfo') || {}).textContent || '';
        q('#ntFreeHud [data-nte="free-reset"]').click();
        fr = await waitFree((f) => !f.clock);
        await sleep(200);
        out.freeAfterClockReset = fr;
        out.clockTransformAfterReset = clock.style.getPropertyValue('transform');
        out.clockFreeAttr = clock.hasAttribute('data-nt-free');

        // Leave edit mode: overlay hides but the saved objects keep their transforms.
        q('#ntEditBar [data-nte="done"]').click(); await sleep(260);
        out.afterDone = { editing: q('#nt').classList.contains('nt-editing'), layerHidden: q('#ntFreeLayer').hidden, boxes: qa('#ntFreeLayer .nt-free-box').length, hud: !!q('#ntFreeHud') };
        out.searchTransformAfterDone = search.style.getPropertyValue('transform');
        out.tileTransformAfterDone = tile.style.getPropertyValue('transform');
        return out;
      })()`);
      assert.equal(r.editing, true);
      assert.equal(r.layerVisible, true);
      assert.equal(r.clockBox && r.searchBox && r.musicBox && r.wordmarkBox && r.eyeBox && r.tileBox && r.addBox && r.topBox, true, 'overlay boxes must exist for every widget: ' + JSON.stringify(r.boxKeys));
      assert.deepEqual(r.clockEntry, { x: 60, y: 40, s: 1 });
      assert.match(r.clockStyle, /translate\(60px, 40px\) scale\(1\)/);
      assert.ok(Math.abs(r.clockDx - 60) <= 1, 'clock must move right by 60 px (got ' + r.clockDx + ')');
      assert.ok(Math.abs(r.clockDy - 40) <= 1, 'clock must move down by 40 px (got ' + r.clockDy + ')');
      assert.ok(Math.abs(r.clockBoxDx - 60) <= 1, 'overlay box must follow the clock horizontally (got ' + r.clockBoxDx + ')');
      assert.ok(Math.abs(r.clockBoxDy - 40) <= 1, 'overlay box must follow the clock vertically (got ' + r.clockBoxDy + ')');
      assert.ok(r.searchEntry && r.searchEntry.s > 1.05 && r.searchEntry.s <= 3, 'search scale must be persisted: ' + JSON.stringify(r.searchEntry));
      assert.ok(r.searchWidthAfter > r.searchWidthBefore + 60, `search must grow (${r.searchWidthBefore} -> ${r.searchWidthAfter})`);
      assert.ok(Math.abs(r.searchRatio - r.searchEntry.s) < 0.03, 'search visual ratio must match the stored scale');
      assert.match(r.searchStyle, /scale\(/);
      assert.deepEqual(r.tileEntry, { x: -24, y: 16, s: 1 });
      assert.ok(Math.abs(r.tileDx + 24) <= 1, 'tile must move left by 24 px (got ' + r.tileDx + ')');
      assert.ok(Math.abs(r.tileDy - 16) <= 1, 'tile must move down by 16 px (got ' + r.tileDy + ')');
      assert.equal(r.incVisible, true, 'selected object must expose the scale buttons');
      assert.match(r.selInfo, /YouTube/);
      assert.deepEqual(r.tileScaled, { x: -24, y: 16, s: 1.05 });
      assert.match(r.tileStyleScaled, /translate\(-24px, 16px\) scale\(1\.05\)/);
      assert.match(r.clockSelInfo, /100%/);
      assert.equal(r.freeAfterClockReset.clock, undefined, 'reset object must drop the clock entry');
      assert.equal(r.clockTransformAfterReset, '');
      assert.equal(r.clockFreeAttr, false);
      assert.ok(r.freeAfterClockReset.search && r.freeAfterClockReset['tile:tile-youtube'], 'other objects keep their layout');
      assert.deepEqual(r.afterDone, { editing: false, layerHidden: true, boxes: 0, hud: false });
      assert.match(r.searchTransformAfterDone, /scale\(/);
      assert.match(r.tileTransformAfterDone, /translate\(-24px, 16px\) scale\(1\.05\)/);
    });

    await check('newtab objects: saved free layout survives reload and Reset clears it', async () => {
      await navigate('pelix://newtab/?edit=1', `location.search === '?edit=1' && !!document.getElementById('ntNav') && document.querySelectorAll('.nt-tile').length === 12`, 12000);
      assert.ok(await waitFor(`(() => { const s = document.querySelector('.nt-search-wrap'); const t = document.querySelector('.nt-tile[data-tile-id="tile-youtube"]'); const c = document.getElementById('ntClock'); return !c.hasAttribute('data-nt-free') && !c.style.getPropertyValue('transform') && s.hasAttribute('data-nt-free') && /scale\\(/.test(s.style.getPropertyValue('transform')) && t.hasAttribute('data-nt-free') && /translate\\(-24px, 16px\\) scale\\(1\\.05\\)/.test(t.style.getPropertyValue('transform')); })()`, 6000), 'saved transforms must be reapplied after loading the new tab');
      assert.ok(await waitFor(`!document.getElementById('ntFreeLayer').hidden && !!document.querySelector('#ntFreeLayer .nt-free-box[data-key="tile:tile-youtube"]') && !!document.querySelector('#ntFreeLayer .nt-free-box[data-key="search"]')`, 4000), 'edit overlay boxes must reappear after reload');
      await evaluate(`(async () => { const s = (ms) => new Promise((r) => setTimeout(r, ms)); document.querySelector('#ntEditBar [data-nte="reset"]').click(); await s(550); })()`);
      assert.ok(await waitFor(`(() => { const s = document.querySelector('.nt-search-wrap'); const t = document.querySelector('.nt-tile[data-tile-id="tile-youtube"]'); const c = document.getElementById('ntClock'); return !s.hasAttribute('data-nt-free') && !t.hasAttribute('data-nt-free') && !c.hasAttribute('data-nt-free') && !s.style.getPropertyValue('transform') && !t.style.getPropertyValue('transform'); })()`, 6000), 'Reset must clear every free transform');
      const st = await evaluate(`window.pelix.call('state.get')`);
      assert.deepEqual(st.state.settings.layout.newtabFree || {}, {});
      await evaluate(`document.getElementById('ntEditBar').querySelector('[data-nte="done"]').click()`);
      await sleep(250);
      await navigate('pelix://newtab/', `!!document.getElementById('ntNav') && document.querySelectorAll('.nt-tile').length === 12`, 12000);
      const persisted = await evaluate(`(() => { const s = document.querySelector('.nt-search-wrap'); const t = document.querySelector('.nt-tile[data-tile-id="tile-youtube"]'); return { search: s.style.getPropertyValue('transform'), tile: t.style.getPropertyValue('transform'), free: document.querySelectorAll('[data-nt-free]').length }; })()`);
      assert.equal(persisted.search, '');
      assert.equal(persisted.tile, '');
      assert.equal(persisted.free, 0);
      assert.deepEqual(logs, []);
    });

    await check('newtab groups: all tiles and the clock panel move and scale as one block', async () => {
      await navigate('pelix://newtab/?edit=1', `location.search === '?edit=1' && !!document.getElementById('ntNav') && document.querySelectorAll('.nt-tile').length === 12`, 12000);
      const r = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const q = (s) => document.querySelector(s); const qa = (s) => [...document.querySelectorAll(s)];
        const pe = (type, x, y, id) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y, pointerId: id, isPrimary: true });
        const stateFree = async () => { const st = await window.pelix.call('state.get'); return (st.state.settings.layout && st.state.settings.layout.newtabFree) || {}; };
        const waitFree = async (fn, ms = 2500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = await stateFree(); if (fn(f)) return f; await sleep(80); } return await stateFree(); };
        const boxOf = (key) => q('#ntFreeLayer .nt-free-box[data-key="' + key + '"]');
        const out = {};
        out.groupBoxes = { tiles: !!boxOf('tiles'), panel: !!boxOf('panel') };
        out.boxClass = boxOf('tiles').className;
        out.barText = (boxOf('tiles').querySelector('.nt-free-group-bar .nt-free-group-name') || {}).textContent || '';
        out.barCursor = getComputedStyle(boxOf('tiles').querySelector('.nt-free-group-bar')).cursor;
        const grid = q('#ntTiles'); const hero = q('#ntHero');
        const tiles = qa('#ntTiles .nt-tile');
        const first = tiles[0]; const last = tiles[tiles.length - 1];
        const f0 = first.getBoundingClientRect(); const l0 = last.getBoundingClientRect();
        const h0 = hero.getBoundingClientRect();
        // Drag the whole tile group by its label.
        const tag = boxOf('tiles').querySelector('.nt-free-group-bar');
        const tr = tag.getBoundingClientRect(); const tx = tr.left + tr.width / 2, ty = tr.top + tr.height / 2;
        tag.dispatchEvent(pe('pointerdown', tx, ty, 21));
        await sleep(60);
        window.dispatchEvent(pe('pointermove', tx + 40, ty + 20, 21));
        await sleep(80);
        window.dispatchEvent(pe('pointerup', tx + 40, ty + 20, 21));
        let fr = await waitFree((f) => f.tiles && f.tiles.x === 40 && f.tiles.y === 20);
        await sleep(200);
        const f1 = first.getBoundingClientRect(); const l1 = last.getBoundingClientRect();
        out.tilesEntry = fr.tiles || null;
        out.firstDx = Math.round(f1.left - f0.left); out.firstDy = Math.round(f1.top - f0.top);
        out.lastDx = Math.round(l1.left - l0.left); out.lastDy = Math.round(l1.top - l0.top);
        out.gridStyle = grid.style.getPropertyValue('transform');
        out.selInfo = (q('#ntFreeHud .nte-selinfo') || {}).textContent || '';
        out.hudDel = !!q('#ntFreeHud [data-nte="obj-del"]');
        // Resize the whole clock panel with its corner handle.
        const handle = boxOf('panel').querySelector('.nt-free-resize');
        const hr = handle.getBoundingClientRect(); const hx = hr.left + hr.width / 2, hy = hr.top + hr.height / 2;
        const grow = Math.round(h0.width * 0.12);
        handle.dispatchEvent(pe('pointerdown', hx, hy, 22));
        await sleep(60);
        window.dispatchEvent(pe('pointermove', hx + grow, hy, 22));
        await sleep(80);
        window.dispatchEvent(pe('pointerup', hx + grow, hy, 22));
        fr = await waitFree((f) => f.panel && f.panel.s > 1.05);
        await sleep(200);
        const h1 = hero.getBoundingClientRect();
        out.panelEntry = fr.panel || null;
        out.heroRatio = Number((h1.width / h0.width).toFixed(3));
        out.heroStyle = hero.style.getPropertyValue('transform');
        // Reset only the tile group; the panel keeps its scale.
        tag.dispatchEvent(pe('pointerdown', tx + 40, ty + 20, 23));
        window.dispatchEvent(pe('pointerup', tx + 40, ty + 20, 23));
        await sleep(200);
        out.tilesSelInfo = (q('#ntFreeHud .nte-selinfo') || {}).textContent || '';
        q('#ntFreeHud [data-nte="free-reset"]').click();
        fr = await waitFree((f) => !f.tiles);
        await sleep(200);
        out.afterReset = { tiles: fr.tiles || null, panel: fr.panel || null, gridTransform: grid.style.getPropertyValue('transform') };
        // Leave a clean page for the following checks: clear every object and close the editor.
        q('#ntEditBar [data-nte="reset"]').click(); await sleep(500);
        q('#ntEditBar [data-nte="done"]').click(); await sleep(280);
        out.afterDone = { editing: q('#nt').classList.contains('nt-editing'), layerHidden: q('#ntFreeLayer').hidden, free: Object.keys(await stateFree()).length };
        return out;
      })()`);
      assert.equal(r.groupBoxes.tiles && r.groupBoxes.panel, true, 'group boxes must exist: ' + JSON.stringify(r.groupBoxes));
      assert.match(r.boxClass, /is-group/);
      assert.match(r.barText, /Все плитки|All tiles/, 'group bar must name the block');
      assert.equal(r.barCursor, 'grab', 'group bar must look draggable');
      assert.deepEqual(r.tilesEntry, { x: 40, y: 20, s: 1 });
      assert.ok(Math.abs(r.firstDx - 40) <= 1 && Math.abs(r.firstDy - 20) <= 1, `first tile must follow the group (${r.firstDx}, ${r.firstDy})`);
      assert.ok(Math.abs(r.lastDx - 40) <= 1 && Math.abs(r.lastDy - 20) <= 1, `last tile must follow the group (${r.lastDx}, ${r.lastDy})`);
      assert.match(r.gridStyle, /translate\(40px, 20px\) scale\(1\)/);
      assert.match(r.selInfo, /Все плитки|All tiles/);
      assert.equal(r.hudDel, false, 'a group must not offer delete');
      assert.ok(r.panelEntry && r.panelEntry.s > 1.05, 'panel scale must be stored: ' + JSON.stringify(r.panelEntry));
      assert.ok(Math.abs(r.heroRatio - r.panelEntry.s) < 0.03, `panel visual ratio ${r.heroRatio} must match ${r.panelEntry.s}`);
      assert.match(r.heroStyle, /scale\(/);
      assert.match(r.tilesSelInfo, /Все плитки|All tiles/);
      assert.equal(r.afterReset.tiles, null, 'group reset must drop the tiles entry');
      assert.equal(r.afterReset.gridTransform, '');
      assert.ok(r.afterReset.panel && r.afterReset.panel.s > 1.05, 'the panel keeps its own transform');
      assert.deepEqual(r.afterDone, { editing: false, layerHidden: true, free: 0 }, 'the group check must leave a clean new tab page');
      assert.deepEqual(logs, []);
    });

    // ── New tab appearance: silhouettes, per-tile/global sizes, panel size, deletes, visibility ──
    await check('newtab appearance: tile & panel shapes/sizes, per-tile controls, block toggles and deletes', async () => {
      const r = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const q = (s) => document.querySelector(s); const qa = (s) => [...document.querySelectorAll(s)];
        const pe = (type, x, y, id) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y, pointerId: id, isPrimary: true });
        const stateSp = async () => { const st = await window.pelix.call('state.get'); return st.state.settings.startPage || {}; };
        const waitSp = async (fn, ms = 3500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const sp = await stateSp(); if (fn(sp)) return sp; await sleep(80); } return await stateSp(); };
        const waitDom = async (fn, ms = 2500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(60); } return fn(); };
        const okConfirm = async () => { for (let i = 0; i < 30 && !q('.modal-back .modal .actions [data-a="1"]'); i++) await sleep(50); const b = q('.modal-back .modal .actions [data-a="1"]'); if (b) b.click(); };
        const boxOf = (key) => q('#ntFreeLayer .nt-free-box[data-key="' + key + '"]');
        const realTiles = () => qa('#ntTiles .nt-tile:not(.nt-tile-add)');
        const tile0 = () => q('#ntTiles .nt-tile:not(.nt-tile-add)');
        const out = {};
        q('#ntNavMore').click(); await sleep(120);
        q('#ntMoreMenu [data-nt-menu="edit"]').click(); await sleep(300);
        out.editing = q('#nt').classList.contains('nt-editing');
        out.editControls = qa('#ntEditBar [data-nte]').map((b) => b.getAttribute('data-nte'));

        // 1) global tile shape cut -> round
        q('#ntEditBar [data-nte="tile-shape"]').click();
        await waitSp((sp) => sp.tileShape === 'round');
        await waitDom(() => tile0() && tile0().classList.contains('shape-round'));
        out.tileShapeRound = { cls: tile0().className, host: q('#ntTiles').dataset.shape, label: q('#ntEditBar [data-nte="tile-shape"]').textContent.trim() };
        out.globalTilesRound = realTiles().every((e) => e.classList.contains('shape-round'));

        // 2) global tile size 100 -> 110 (+5 twice): scale var grows and the tiles get taller
        const h0 = tile0().getBoundingClientRect().height;
        q('#ntEditBar [data-nte="tile-size-inc"]').click();
        q('#ntEditBar [data-nte="tile-size-inc"]').click();
        await waitSp((sp) => sp.tileSize === 110);
        await waitDom(() => Math.abs(parseFloat(getComputedStyle(q('#ntTiles')).getPropertyValue('--ts')) - 1.1) < 0.001);
        await sleep(160);
        const h1 = tile0().getBoundingClientRect().height;
        out.tileSize = { val: q('#ntEditBar [data-val="tile-size"]').textContent.trim(), h0: Math.round(h0), h1: Math.round(h1), ts: q('#ntTiles').style.getPropertyValue('--ts') };

        // 3) per-tile shape: first tile takes its own silhouette (round -> square), the second keeps following global
        tile0().querySelector('[data-op="shape"]').click();
        await waitSp((sp) => sp.tiles && sp.tiles[0] && sp.tiles[0].shape === 'square');
        await waitDom(() => tile0().classList.contains('shape-square'));
        out.tileOwnShape = { first: tile0().dataset.shape, second: realTiles()[1].dataset.shape, stateShape: (await stateSp()).tiles[0].shape, title: tile0().querySelector('[data-op="shape"]').title };

        // 4) per-tile size cycles m -> l -> s (wraps); l spans two grid columns
        const wBefore = tile0().getBoundingClientRect().width;
        out.tileSizeBefore = tile0().dataset.size;
        tile0().querySelector('[data-op="resize"]').click();
        await waitSp((sp) => sp.tiles[0].size === 'l');
        await waitDom(() => tile0().dataset.size === 'l');
        await sleep(160);
        out.tileSizeL = { size: tile0().dataset.size, w: Math.round(tile0().getBoundingClientRect().width), title: tile0().querySelector('[data-op="resize"]').title };
        tile0().querySelector('[data-op="resize"]').click();
        await waitSp((sp) => sp.tiles[0].size === 's');
        await waitDom(() => tile0().dataset.size === 's');
        await sleep(160);
        out.tileSizeS = { size: tile0().dataset.size, w: Math.round(tile0().getBoundingClientRect().width), title: tile0().querySelector('[data-op="resize"]').title };
        out.tileSizeBeforeW = Math.round(wBefore);

        // 5) panel shape cut -> round -> square -> pill and panel size 100 -> 110
        q('#ntEditBar [data-nte="panel-shape"]').click(); await waitSp((sp) => sp.panelShape === 'round');
        q('#ntEditBar [data-nte="panel-shape"]').click(); await waitSp((sp) => sp.panelShape === 'square');
        q('#ntEditBar [data-nte="panel-shape"]').click(); await waitSp((sp) => sp.panelShape === 'pill');
        await waitDom(() => q('#ntHero').classList.contains('shape-pill'));
        out.panelShape = { cls: q('#ntHero').className, data: q('#ntHero').dataset.shape, label: q('#ntEditBar [data-nte="panel-shape"]').textContent.trim(), pillRadius: getComputedStyle(q('#ntHero'), '::before').borderRadius };
        const ph0 = q('#ntHero').getBoundingClientRect().height; const pf0 = parseFloat(getComputedStyle(q('#ntClock')).fontSize);
        q('#ntEditBar [data-nte="panel-size-inc"]').click();
        q('#ntEditBar [data-nte="panel-size-inc"]').click();
        await waitSp((sp) => sp.panelSize === 110);
        await waitDom(() => Math.abs(parseFloat(q('#ntHero').style.getPropertyValue('--panel-scale')) - 1.1) < 0.001);
        await sleep(160);
        out.panelSize = { val: q('#ntEditBar [data-val="panel-size"]').textContent.trim(), h0: Math.round(ph0), h1: Math.round(q('#ntHero').getBoundingClientRect().height), f0: Math.round(pf0), f1: Math.round(parseFloat(getComputedStyle(q('#ntClock')).fontSize)), scale: q('#ntHero').style.getPropertyValue('--panel-scale') };

        // 6) block visibility from the edit bar (hide Search, then bring it back)
        q('#ntEditBar [data-block="showSearch"]').click();
        await waitSp((sp) => sp.showSearch === false);
        await waitDom(() => q('#ntSearchWrap').hidden === true);
        out.searchHidden = { hidden: q('#ntSearchWrap').hidden, pressed: q('#ntEditBar [data-block="showSearch"]').getAttribute('aria-pressed'), boxGone: !boxOf('search') };
        q('#ntEditBar [data-block="showSearch"]').click();
        await waitSp((sp) => sp.showSearch === true);
        await waitDom(() => q('#ntSearchWrap').hidden === false && !!boxOf('search'));
        out.searchBack = q('#ntSearchWrap').hidden === false;

        // 7) tile delete op: cancel keeps the tile, confirm removes it
        const delIdx = realTiles().length - 1;
        const delId = realTiles()[delIdx].dataset.tileId; const nBefore = realTiles().length;
        realTiles()[delIdx].querySelector('[data-op="del"]').click();
        await sleep(200);
        out.delDialog = !!q('.modal-back .modal .actions [data-a="1"]');
        out.delDialogDanger = !!(q('.modal-back .modal .actions [data-a="1"]') || {}).classList && q('.modal-back .modal .actions [data-a="1"]').classList.contains('danger');
        q('.modal-back .modal .actions [data-a="0"]').click(); await sleep(240);
        out.delCancelKept = realTiles().length === nBefore && realTiles().some((e) => e.dataset.tileId === delId);
        realTiles()[delIdx].querySelector('[data-op="del"]').click();
        await sleep(200);
        await okConfirm();
        await waitSp((sp) => sp.tiles.length === nBefore - 1 && !sp.tiles.some((x) => x.id === delId));
        await waitDom(() => realTiles().length === nBefore - 1 && !q('#ntTiles .nt-tile[data-tile-id="' + delId + '"]'));
        out.tileDeleted = { count: realTiles().length, stateLen: (await stateSp()).tiles.length };

        // 8) delete from the free editor HUD: tile-add, music widget, clock panel
        let bb = boxOf('tile-add').getBoundingClientRect(); let sx = bb.left + bb.width / 2, sy = bb.top + bb.height / 2;
        boxOf('tile-add').dispatchEvent(pe('pointerdown', sx, sy, 21)); window.dispatchEvent(pe('pointerup', sx, sy, 21)); await sleep(180);
        out.hudAdd = { del: !!q('#ntFreeHud [data-nte="obj-del"]'), shape: !!q('#ntFreeHud [data-nte="obj-shape"]') };
        q('#ntFreeHud [data-nte="obj-del"]').click();
        await waitSp((sp) => sp.showAddTile === false);
        await waitDom(() => !q('#ntTiles .nt-tile-add'));
        out.addTileGone = !q('#ntTiles .nt-tile-add') && q('#ntEditBar [data-block="showAddTile"]').getAttribute('aria-pressed') === 'false';
        bb = boxOf('music').getBoundingClientRect(); sx = bb.left + bb.width / 2; sy = bb.top + bb.height / 2;
        boxOf('music').dispatchEvent(pe('pointerdown', sx, sy, 22)); window.dispatchEvent(pe('pointerup', sx, sy, 22)); await sleep(180);
        out.hudMusic = { del: !!q('#ntFreeHud [data-nte="obj-del"]'), shape: !!q('#ntFreeHud [data-nte="obj-shape"]') };
        q('#ntFreeHud [data-nte="obj-del"]').click();
        await waitSp((sp) => sp.showMusic === false);
        await waitDom(() => q('#ntWMusic').hidden === true);
        out.musicGone = { hidden: q('#ntWMusic').hidden, pressed: q('#ntEditBar [data-block="showMusic"]').getAttribute('aria-pressed'), boxGone: !boxOf('music') };
        bb = boxOf('clock').getBoundingClientRect(); sx = bb.left + bb.width / 2; sy = bb.top + bb.height / 2;
        boxOf('clock').dispatchEvent(pe('pointerdown', sx, sy, 23)); window.dispatchEvent(pe('pointerup', sx, sy, 23)); await sleep(180);
        q('#ntFreeHud [data-nte="obj-del"]').click();
        await waitSp((sp) => sp.showClock === false && sp.showDate === false && sp.showWeather === false);
        await waitDom(() => q('#ntHero').hidden === true);
        out.clockGone = { heroHidden: q('#ntHero').hidden, clockPressed: q('#ntEditBar [data-block="showClock"]').getAttribute('aria-pressed'), panelBoxes: ['clock', 'greet', 'date', 'weekday', 'weather'].filter((k) => !!boxOf(k)).length };
        for (const b of ['showClock', 'showDate', 'showWeather', 'showMusic', 'showAddTile']) q('#ntEditBar [data-block="' + b + '"]').click();
        await waitSp((sp) => sp.showClock !== false && sp.showDate !== false && sp.showWeather !== false && sp.showMusic !== false && sp.showAddTile !== false);
        await waitDom(() => q('#ntHero').hidden === false && q('#ntWMusic').hidden === false && !!q('#ntTiles .nt-tile-add') && !!boxOf('music') && !!boxOf('clock'));
        out.restored = { hero: !q('#ntHero').hidden, music: !q('#ntWMusic').hidden, addTile: !!q('#ntTiles .nt-tile-add'), clockBox: !!boxOf('clock'), musicBox: !!boxOf('music'), togglesOn: qa('#ntEditBar [data-nte="block"].on').length };

        // 9) HUD per-tile controls: obj-size and obj-shape cycle the selected tile, obj-del deletes it with confirm
        const tEl = realTiles()[0]; const targetId = tEl.dataset.tileId; const n2 = realTiles().length; const key = 'tile:' + targetId;
        bb = boxOf(key).getBoundingClientRect(); sx = bb.left + bb.width / 2; sy = bb.top + bb.height / 2;
        boxOf(key).dispatchEvent(pe('pointerdown', sx, sy, 24)); window.dispatchEvent(pe('pointerup', sx, sy, 24)); await sleep(200);
        out.objHud = { shapeBtn: !!q('#ntFreeHud [data-nte="obj-shape"]'), sizeBtn: !!q('#ntFreeHud [data-nte="obj-size"]'), delBtn: !!q('#ntFreeHud [data-nte="obj-del"]'), shapeText: ((q('#ntFreeHud [data-nte="obj-shape"]') || {}).textContent || '').trim() };
        const sizeBefore = tEl.dataset.size; const shapeBefore = tEl.dataset.shape;
        q('#ntFreeHud [data-nte="obj-size"]').click();
        await waitSp((sp) => { const x = sp.tiles.find((t) => t.id === targetId); return !!x && x.size !== sizeBefore; });
        await waitDom(() => q('#ntTiles .nt-tile[data-tile-id="' + targetId + '"]').dataset.size !== sizeBefore);
        out.objSize = { before: sizeBefore, after: q('#ntTiles .nt-tile[data-tile-id="' + targetId + '"]').dataset.size };
        const shapeDom = () => q('#ntTiles .nt-tile[data-tile-id="' + targetId + '"]');
        q('#ntFreeHud [data-nte="obj-shape"]').click();
        await waitDom(() => { const e = shapeDom(); return !!e && e.dataset.shape !== shapeBefore; });
        const midShape = shapeDom().dataset.shape;
        // Cycle on: pill -> cut, then back to the global round: the tile drops its own silhouette and follows global again.
        q('#ntFreeHud [data-nte="obj-shape"]').click();
        await waitDom(() => shapeDom().dataset.shape !== midShape);
        const thirdShape = shapeDom().dataset.shape;
        q('#ntFreeHud [data-nte="obj-shape"]').click();
        await waitDom(() => shapeDom().dataset.shape === 'round');
        await waitSp((sp) => { const x = sp.tiles.find((t) => t.id === targetId); return !!x && x.shape === ''; });
        out.objShape = { before: shapeBefore, mid: midShape, third: thirdShape, after: shapeDom().dataset.shape, own: (await stateSp()).tiles.find((t) => t.id === targetId).shape };
        q('#ntFreeHud [data-nte="obj-del"]').click(); await sleep(200);
        out.objDelDialog = !!q('.modal-back .modal .actions [data-a="1"]');
        await okConfirm();
        await waitSp((sp) => sp.tiles.length === n2 - 1 && !sp.tiles.some((x) => x.id === targetId));
        await waitDom(() => realTiles().length === n2 - 1);
        out.objDeleted = realTiles().length === n2 - 1;

        // 10) close edit mode; appearance must already be live and persisted for the next load
        q('#ntEditBar [data-nte="done"]').click(); await sleep(280);
        out.afterDone = { editing: q('#nt').classList.contains('nt-editing'), hostShape: q('#ntTiles').dataset.shape, firstShape: tile0().dataset.shape, heroShape: q('#ntHero').dataset.shape, heroScale: q('#ntHero').style.getPropertyValue('--panel-scale') };
        const spEnd = await stateSp();
        out.persisted = { tileShape: spEnd.tileShape, tileSize: spEnd.tileSize, panelShape: spEnd.panelShape, panelSize: spEnd.panelSize, showSearch: spEnd.showSearch, showMusic: spEnd.showMusic, showAddTile: spEnd.showAddTile, tiles: spEnd.tiles.length };
        return out;
      })()`);
      assert.equal(r.editing, true);
      for (const k of ['tile-shape', 'tile-size-dec', 'tile-size-inc', 'panel-shape', 'panel-size-dec', 'panel-size-inc', 'block', 'reset', 'done']) assert.ok(r.editControls.includes(k), 'edit bar missing control ' + k);
      assert.equal(r.tileShapeRound.host, 'round'); assert.equal(r.tileShapeRound.label, 'Скруглённая');
      assert.ok(r.tileShapeRound.cls.includes('shape-round'));
      assert.equal(r.globalTilesRound, true, 'every tile without its own shape follows the global tile shape');
      assert.equal(r.tileSize.val, '110%');
      assert.equal(r.tileSize.ts, '1.1');
      assert.ok(r.tileSize.h1 > r.tileSize.h0 + 5, `tile height must grow with global size (${r.tileSize.h0} -> ${r.tileSize.h1})`);
      assert.equal(r.tileOwnShape.first, 'square', 'first tile keeps its own silhouette');
      assert.equal(r.tileOwnShape.second, 'round', 'other tiles still follow the global shape');
      assert.equal(r.tileOwnShape.stateShape, 'square');
      assert.match(r.tileOwnShape.title, /Прямоугольная/);
      assert.equal(r.tileSizeBefore, 'm');
      assert.equal(r.tileSizeL.size, 'l'); assert.match(r.tileSizeL.title, /Большая/);
      assert.ok(r.tileSizeL.w > r.tileSizeBeforeW * 1.6, `large tile must span two columns (${r.tileSizeBeforeW} -> ${r.tileSizeL.w})`);
      assert.equal(r.tileSizeS.size, 's'); assert.match(r.tileSizeS.title, /Маленькая/);
      assert.ok(r.tileSizeS.w < r.tileSizeBeforeW * 1.6, 'small tile returns to a single column');
      assert.ok(r.panelShape.cls.includes('shape-pill')); assert.equal(r.panelShape.data, 'pill'); assert.equal(r.panelShape.label, 'Капсула');
      assert.ok(parseInt(r.panelShape.pillRadius, 10) >= 900, 'pill panel must have a stadium radius: ' + r.panelShape.pillRadius);
      assert.equal(r.panelSize.val, '110%'); assert.equal(r.panelSize.scale, '1.1');
      assert.ok(r.panelSize.h1 > r.panelSize.h0 + 4, `panel height must grow with panel size (${r.panelSize.h0} -> ${r.panelSize.h1})`);
      assert.ok(r.panelSize.f1 > r.panelSize.f0 + 2, `clock text must scale with panel size (${r.panelSize.f0} -> ${r.panelSize.f1})`);
      assert.deepEqual(r.searchHidden, { hidden: true, pressed: 'false', boxGone: true });
      assert.equal(r.searchBack, true);
      assert.equal(r.delDialog, true, 'deleting a tile must ask for confirmation');
      assert.equal(r.delDialogDanger, true);
      assert.equal(r.delCancelKept, true, 'cancel must keep the tile');
      assert.equal(r.tileDeleted.count, 10, 'one of the 11 default tiles must be removed'); assert.equal(r.tileDeleted.stateLen, 10);
      assert.deepEqual(r.hudAdd, { del: true, shape: false });
      assert.equal(r.addTileGone, true, 'deleting the add tile hides the button and flips its block off');
      assert.deepEqual(r.hudMusic, { del: true, shape: false });
      assert.deepEqual(r.musicGone, { hidden: true, pressed: 'false', boxGone: true });
      assert.equal(r.clockGone.heroHidden, true); assert.equal(r.clockGone.clockPressed, 'false'); assert.equal(r.clockGone.panelBoxes, 0);
      assert.equal(r.restored.hero, true); assert.equal(r.restored.music, true); assert.equal(r.restored.addTile, true); assert.equal(r.restored.clockBox, true); assert.equal(r.restored.musicBox, true);
      assert.equal(r.restored.togglesOn, 9, 'all nine block toggles are on again');
      assert.deepEqual(r.objHud.shapeBtn, true); assert.equal(r.objHud.sizeBtn, true); assert.equal(r.objHud.delBtn, true);
      assert.ok(r.objHud.shapeText.length > 0, 'shape button shows the current silhouette name');
      assert.deepEqual(r.objSize, { before: 's', after: 'm' });
      assert.equal(r.objShape.before, 'square');
      assert.equal(r.objShape.mid, 'pill', 'obj-shape cycles square -> pill');
      assert.equal(r.objShape.third, 'cut', 'obj-shape cycles pill -> cut');
      assert.equal(r.objShape.after, 'round', 'obj-shape cycles cut -> global round');
      assert.equal(r.objShape.own, '', 'landing on the global shape stores an empty override so the tile follows future global changes');
      assert.equal(r.objDelDialog, true, 'HUD delete on a tile must ask for confirmation');
      assert.equal(r.objDeleted, true);
      assert.equal(r.afterDone.editing, false);
      assert.equal(r.afterDone.hostShape, 'round'); assert.equal(r.afterDone.firstShape, 'round'); assert.equal(r.afterDone.heroShape, 'pill'); assert.equal(r.afterDone.heroScale, '1.1');
      assert.equal(r.persisted.tileShape, 'round'); assert.equal(r.persisted.tileSize, 110); assert.equal(r.persisted.panelShape, 'pill'); assert.equal(r.persisted.panelSize, 110);
      assert.equal(r.persisted.showSearch, true); assert.equal(r.persisted.showMusic, true); assert.equal(r.persisted.showAddTile, true); assert.equal(r.persisted.tiles, 9);
      assert.deepEqual(logs, []);
    });

    await check('newtab appearance survives reload; settings Start page card edits and resets it', async () => {
      await navigate('pelix://newtab/', `!!document.getElementById('ntNav') && document.querySelectorAll('.nt-tile').length === 10`, 12000);
      const live = await evaluate(`(() => { const t = document.querySelector('#ntTiles .nt-tile:not(.nt-tile-add)'); const h = document.getElementById('ntHero'); return { cls: t.className, size: t.dataset.size, hostShape: document.getElementById('ntTiles').dataset.shape, ts: getComputedStyle(document.getElementById('ntTiles')).getPropertyValue('--ts').trim(), hero: h.className, scale: h.style.getPropertyValue('--panel-scale'), add: !!document.querySelector('.nt-tile-add'), search: !document.getElementById('ntSearchWrap').hidden, music: !document.getElementById('ntWMusic').hidden }; })()`);
      assert.ok(live.cls.includes('shape-round') && live.cls.includes('size-m'), 'per-tile size and global-following shape must survive reload: ' + live.cls);
      assert.equal(live.hostShape, 'round'); assert.equal(live.ts, '1.1');
      assert.ok(live.hero.includes('shape-pill')); assert.equal(live.scale, '1.1');
      assert.equal(live.add, true); assert.equal(live.search, true); assert.equal(live.music, true);

      await navigate('pelix://settings/#start', `!!document.querySelector('.card')`, 12000);
      const s = await evaluate(`(async () => {
        const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
        const rows = () => { const card = [...document.querySelectorAll('.card')].find((c) => /Блоки стартовой страницы/.test((c.querySelector('h2') || {}).textContent || '')); return card ? [...card.querySelectorAll('.setting')] : []; };
        const row = (name) => rows().find((r) => ((r.querySelector('.name') || {}).textContent || '').trim() === name) || null;
        const stateSp = async () => { const st = await window.pelix.call('state.get'); return st.state.settings.startPage || {}; };
        const waitSp = async (fn, ms = 3500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const sp = await stateSp(); if (fn(sp)) return sp; await sleep(80); } return await stateSp(); };
        const out = {};
        const card0 = [...document.querySelectorAll('.card')].find((c) => /Блоки стартовой страницы/.test((c.querySelector('h2') || {}).textContent || ''));
        out.card = !!card0;
        out.names = rows().map((r) => ((r.querySelector('.name') || {}).textContent || '').trim());
        out.toggleCount = rows().filter((r) => r.querySelector('.switch input')).length;
        out.note = (card0.querySelector('.note.mt8') || {}).textContent || '';
        const setVal = (name, sel, v) => { const el = row(name).querySelector(sel); el.value = String(v); el.dispatchEvent(new Event('change', { bubbles: true })); };
        setVal('Форма плиток', 'select', 'pill'); await waitSp((sp) => sp.tileShape === 'pill');
        setVal('Размер плиток', 'input[type=range]', 120); await waitSp((sp) => sp.tileSize === 120);
        setVal('Форма панели часов', 'select', 'round'); await waitSp((sp) => sp.panelShape === 'round');
        setVal('Размер панели часов', 'input[type=range]', 90); await waitSp((sp) => sp.panelSize === 90);
        const sw = row('Поиск').querySelector('.switch input'); sw.click(); await waitSp((sp) => sp.showSearch === false);
        out.afterHide = (await stateSp()).showSearch === false;
        const sw2 = row('Поиск').querySelector('.switch input'); sw2.click(); await waitSp((sp) => sp.showSearch === true);
        out.afterShow = (await stateSp()).showSearch === true;
        out.afterEdit = await stateSp();
        const reset = () => { const card = [...document.querySelectorAll('.card')].find((c) => /Блоки стартовой страницы/.test((c.querySelector('h2') || {}).textContent || '')); return [...(card ? card.querySelectorAll('button.btn') : [])].find((b) => /Сбросить оформление/.test(b.textContent || '')) || null; };
        out.resetBtn = !!reset();
        reset().click();
        await waitSp((sp) => sp.tileShape === 'cut' && sp.tileSize === 100 && sp.panelShape === 'cut' && sp.panelSize === 100);
        await sleep(250);
        out.afterReset = await stateSp();
        out.tilesAfterReset = out.afterReset.tiles.length;
        return out;
      })()`);
      assert.equal(s.card, true, 'Start page blocks card must render');
      for (const nm of ['Часы', 'Дата', 'Погода', 'Пространства', 'Глаз и надпись PELIX', 'Поиск', 'Музыка', 'Верхняя панель', 'Кнопка «Добавить сайт»', 'Форма плиток', 'Размер плиток', 'Форма панели часов', 'Размер панели часов']) assert.ok(s.names.includes(nm), 'start page card missing row ' + nm + ' (rows: ' + s.names.join(' | ') + ')');
      assert.equal(s.toggleCount, 9, 'nine visibility toggles');
      assert.match(s.note, /Внешний вид стартовой страницы/);
      assert.equal(s.afterHide, true); assert.equal(s.afterShow, true);
      assert.equal(s.afterEdit.tileShape, 'pill'); assert.equal(s.afterEdit.tileSize, 120); assert.equal(s.afterEdit.panelShape, 'round'); assert.equal(s.afterEdit.panelSize, 90);
      assert.equal(s.resetBtn, true, 'appearance reset button must exist');
      assert.equal(s.afterReset.tileShape, 'cut'); assert.equal(s.afterReset.tileSize, 100); assert.equal(s.afterReset.panelShape, 'cut'); assert.equal(s.afterReset.panelSize, 100);
      assert.equal(s.afterReset.showSearch, true);
      assert.equal(s.tilesAfterReset, 9, 'resetting appearance must not restore deleted tiles');
      await navigate('pelix://newtab/', `!!document.getElementById('ntNav') && document.querySelectorAll('.nt-tile').length === 10`, 12000);
      const back = await evaluate(`(() => { const t = document.querySelector('#ntTiles .nt-tile:not(.nt-tile-add)'); const h = document.getElementById('ntHero'); return { cls: t.className, ts: document.getElementById('ntTiles').style.getPropertyValue('--ts'), hero: h.className, scale: h.style.getPropertyValue('--panel-scale') }; })()`);
      assert.ok(back.cls.includes('shape-cut') && back.cls.includes('shape-round') === false, 'global reset returns tiles to the chamfered default: ' + back.cls);
      assert.equal(back.ts, '1'); assert.equal(back.scale, '1'); assert.ok(back.hero.includes('shape-cut'));
      assert.deepEqual(logs, []);
    });

    // ── Toolbar customization (chrome target + settings editor) ─────────────────────────────
    const chromeTarget = (targets || []).find((x) => /pelix:\/\/chrome\/$/i.test(x.url));
    assert.ok(chromeTarget, 'chrome DevTools target not found');
    const cws = new WebSocket(chromeTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => { cws.onopen = res; cws.onerror = rej; });
    let cseq = 0; const cpend = new Map(); const cerrs = [];
    cws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg.id && cpend.has(msg.id)) {
        const p = cpend.get(msg.id); cpend.delete(msg.id);
        if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        cerrs.push('[exception] ' + ((d.exception && d.exception.description) || d.text));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        cerrs.push(`[log.error] ${msg.params.entry.text} ${msg.params.entry.url || ''}`);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        cerrs.push('[console.error] ' + msg.params.args.map((a) => (a.value !== undefined ? a.value : a.description)).join(' '));
      }
    };
    const csend = (method, params) => new Promise((resolve, reject) => {
      const id = ++cseq;
      const timer = setTimeout(() => {
        if (!cpend.has(id)) return;
        cpend.delete(id);
        reject(new Error(`chrome CDP ${method} timed out after 30s`));
      }, 30000);
      const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
      cpend.set(id, { resolve: done(resolve), reject: done(reject) });
      cws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ceval = async (expression) => {
      const r = await csend('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('chrome eval failed: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
      return r.result ? r.result.value : undefined;
    };
    const cwait = async (expression, timeout = 6000) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        try { if (await ceval(expression)) return true; } catch (_) {}
        await sleep(120);
      }
      return false;
    };
    try {
      await csend('Runtime.enable'); await csend('Log.enable');

      await check('chrome toolbar: defaults render nav buttons and toolbar items (no game/monitor/perf)', async () => {
        const info = await ceval(`(() => {
          const ids = (sel) => [...document.querySelectorAll(sel)].filter((e) => !e.hidden).map((e) => e.getAttribute('data-tb'));
          const lastTab = document.querySelector('#tabstrip .tab:last-child');
          const lr = lastTab ? lastTab.getBoundingClientRect() : null;
          const tn = document.getElementById('tabNew').getBoundingClientRect();
          const ww = document.getElementById('winNewWrap').getBoundingClientRect();
          const bar = document.getElementById('tabbar').getBoundingClientRect();
          return { left: ids('#tbLeft [data-tb]'), right: ids('#tbActions [data-tb]'), editBar: !document.getElementById('tbEditBar').hidden, model: !!window.PGToolbar, h: Math.round(document.getElementById('toolbar').getBoundingClientRect().height), tabPlusGap: Math.round(tn.left - (lr ? lr.right : 0)), winRightGap: Math.round(bar.right - ww.right) };
        })()`);
        assert.deepEqual(info.left, ['back', 'forward', 'reload', 'home']);
        assert.deepEqual(info.right, ['sidebar', 'music', 'screenshot', 'downloads', 'extensions', 'menu']);
        assert.equal(info.editBar, false, 'edit bar starts hidden');
        assert.equal(info.model, true, 'shared toolbar model is loaded');
        assert.ok(info.h >= 40, 'toolbar has its normal height (' + info.h + ')');
        assert.ok(info.tabPlusGap >= 0 && info.tabPlusGap <= 12, 'tab plus must sit right after the last tab (gap ' + info.tabPlusGap + ')');
        assert.ok(info.winRightGap >= 0 && info.winRightGap <= 20, '+ Window button must stay pinned to the right edge (gap ' + info.winRightGap + ')');
      });

      await check('chrome toolbar: layout IPC reorders both zones, resizes and hides buttons', async () => {
        const saved = await ceval(`window.pelixChrome.call('toolbar.layout', { left: ['home','back','reload'], right: ['extensions','menu','music','downloads'], sizes: { home: 42, music: 44 }, size: 30 })`);
        assert.equal(saved.ok, true);
        assert.deepEqual(saved.layout.left, ['home', 'back', 'reload']);
        assert.deepEqual(saved.layout.right, ['extensions', 'menu', 'music', 'downloads']);
        assert.ok(await cwait(`(() => { const l = [...document.querySelectorAll('#tbLeft [data-tb]')].filter((e) => !e.hidden).map((e) => e.getAttribute('data-tb')); return l[0] === 'home' && l.length === 3 && document.querySelectorAll('#tbActions [data-tb]').length === 4; })()`), 'toolbar DOM did not apply the saved layout');
        const info = await ceval(`(() => {
          const r = (e) => { const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), x: Math.round(b.left) }; };
          const l = [...document.querySelectorAll('#tbLeft [data-tb]')].filter((e) => !e.hidden);
          return { left: l.map((e) => ({ id: e.getAttribute('data-tb'), ...r(e) })), right: [...document.querySelectorAll('#tbActions [data-tb]')].map((e) => ({ id: e.getAttribute('data-tb'), ...r(e) })), h: Math.round(document.getElementById('toolbar').getBoundingClientRect().height), layout: null };
        })()`);
        assert.deepEqual(info.left.map((x) => x.id), ['home', 'back', 'reload']);
        assert.deepEqual(info.right.map((x) => x.id), ['extensions', 'menu', 'music', 'downloads']);
        assert.equal(info.left[0].w, 42); assert.equal(info.left[1].w, 30); assert.equal(info.left[2].w, 30);
        assert.ok(info.left[0].x < info.left[1].x && info.left[1].x < info.left[2].x, 'left buttons must follow layout order');
        assert.equal(info.right[1].w, 30, 'menu uses global size 30');
        assert.equal(info.right[2].w, 44, 'music keeps per-button size 44');
        assert.ok(info.h >= 54, 'toolbar grows for the 44px button (' + info.h + ')');
        const st = await ceval(`window.pelixChrome.call('state.get')`);
        assert.deepEqual(st.state.settings.layout.toolbarLeft, ['home', 'back', 'reload']);
        assert.deepEqual(st.state.settings.layout.toolbarItems, ['extensions', 'menu', 'music', 'downloads']);
        assert.deepEqual(st.state.settings.layout.toolbarSizes, { home: 42, music: 44 });
        assert.equal(st.state.settings.layout.toolbarSize, 30);
        assert.equal(st.state.settings.layout.toolbarLayoutVersion, 2);
      });

      await check('chrome toolbar: edit mode on the bar selects, resizes, hides, adds, drags and resets buttons', async () => {
        const ed = await evaluate(`window.pelix.call('toolbar.edit', {})`);
        assert.equal(ed.ok, true);
        assert.ok(await cwait(`document.getElementById('toolbar').classList.contains('tb-editing') && !document.getElementById('tbEditBar').hidden`), 'edit mode did not start on chrome');
        const start = await ceval(`(() => ({ grips: document.querySelectorAll('.tbe-grip').length, xs: document.querySelectorAll('.tbe-x').length, adds: [...document.querySelectorAll('#tbEditBar [data-tbe="add"]')].map((e) => e.getAttribute('data-tb-id')) }))()`);
        assert.equal(start.grips, 7, 'grips for 3 left + 4 right visible buttons');
        assert.equal(start.xs, 7);
        for (const id of ['forward', 'sidebar', 'music'].filter((x) => x !== 'music')) assert.ok(start.adds.includes(id), `hidden list should contain ${id}`);
        const r = await ceval(`(async () => {
          const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
          const q = (s) => document.querySelector(s);
          const out = {};
          q('#tbActions [data-tb="music"]').click(); await sleep(120);
          out.sel = [...document.querySelectorAll('.tbe-item.sel')].map((e) => e.getAttribute('data-tb'));
          out.selInfoBefore = (q('.tbe-selinfo') || {}).textContent || '';
          q('#tbEditBar [data-tbe="size-inc"]').click();
          for (let i = 0; i < 30; i++) { await sleep(100); if (Math.round(q('#tbActions [data-tb="music"]').getBoundingClientRect().width) === 45) break; }
          out.musicW = Math.round(q('#tbActions [data-tb="music"]').getBoundingClientRect().width);
          out.selInfo = (q('.tbe-selinfo') || {}).textContent || '';
          q('#tbActions [data-tb="music"] .tbe-x').click();
          for (let i = 0; i < 30; i++) { await sleep(100); if (!q('#tbActions [data-tb="music"]')) break; }
          out.rightAfterHide = [...document.querySelectorAll('#tbActions [data-tb]')].map((e) => e.getAttribute('data-tb'));
          out.addHasMusic = !!q('#tbEditBar [data-tbe="add"][data-tb-id="music"]');
          q('#tbEditBar [data-tbe="add"][data-tb-id="music"]').click();
          for (let i = 0; i < 30; i++) { await sleep(100); if (q('#tbActions [data-tb="music"]')) break; }
          out.rightAfterAdd = [...document.querySelectorAll('#tbActions [data-tb]')].map((e) => e.getAttribute('data-tb'));
          // Drag "home" after "back" inside the left zone.
          const home = q('#tbLeft [data-tb="home"]'); const back = q('#tbLeft [data-tb="back"]');
          const dt = new DataTransfer();
          home.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
          const br = back.getBoundingClientRect();
          const x = br.right - 2, y = br.top + br.height / 2;
          back.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
          back.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
          home.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
          for (let i = 0; i < 30; i++) { await sleep(100); const l = [...document.querySelectorAll('#tbLeft [data-tb]')].filter((e) => !e.hidden).map((e) => e.getAttribute('data-tb')); if (l[0] === 'back' && l[1] === 'home') break; }
          out.leftAfterDrag = [...document.querySelectorAll('#tbLeft [data-tb]')].filter((e) => !e.hidden).map((e) => e.getAttribute('data-tb'));
          // Corner grip: drag "home" to the maximum size (48).
          const h2 = q('#tbLeft [data-tb="home"]'); const grip = h2.querySelector('.tbe-grip');
          const gr = grip.getBoundingClientRect(); const sx = gr.left + 4, sy = gr.top + 4;
          grip.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: sx, clientY: sy }));
          window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: sx + 40, clientY: sy + 40 }));
          await sleep(80);
          window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: sx + 40, clientY: sy + 40 }));
          for (let i = 0; i < 30; i++) { await sleep(100); if (Math.round(q('#tbLeft [data-tb="home"]').getBoundingClientRect().width) === 48) break; }
          out.homeW = Math.round(q('#tbLeft [data-tb="home"]').getBoundingClientRect().width);
          for (let i = 0; i < 30; i++) { await sleep(100); const st = await window.pelixChrome.call('state.get'); const l = st.state.settings.layout; if (l.toolbarSizes && l.toolbarSizes.home === 48 && l.toolbarSizes.music === 45 && l.toolbarLeft.join() === 'back,home,reload') break; }
          out.layout = (await window.pelixChrome.call('state.get')).state.settings.layout;
          return out;
        })()`);
        assert.deepEqual(r.sel, ['music']);
        assert.match(r.selInfoBefore, /44/);
        assert.match(r.selInfo, /45/);
        assert.equal(r.musicW, 45, '+ button bumps the selected button by 1px');
        assert.deepEqual(r.rightAfterHide, ['extensions', 'menu', 'downloads']);
        assert.equal(r.addHasMusic, true);
        assert.deepEqual(r.rightAfterAdd, ['extensions', 'menu', 'downloads', 'music']);
        assert.deepEqual(r.leftAfterDrag, ['back', 'home', 'reload']);
        assert.equal(r.homeW, 48, 'grip resizes up to the 48px clamp');
        assert.deepEqual(r.layout.toolbarLeft, ['back', 'home', 'reload']);
        assert.deepEqual(r.layout.toolbarItems, ['extensions', 'menu', 'downloads', 'music']);
        assert.deepEqual(r.layout.toolbarSizes, { home: 48, music: 45 });
        // Reset from the on-bar edit bar restores defaults, then Done closes edit mode.
        const done = await ceval(`(async () => {
          const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
          document.querySelector('#tbEditBar [data-tbe="reset"]').click();
          for (let i = 0; i < 30; i++) { await sleep(100); const l = [...document.querySelectorAll('#tbLeft [data-tb]')].filter((e) => !e.hidden).map((e) => e.getAttribute('data-tb')); if (l.join() === 'back,forward,reload,home' && document.querySelectorAll('#tbActions [data-tb]').length === 6) break; }
          document.querySelector('#tbEditBar [data-tbe="done"]').click(); await sleep(150);
          return { left: [...document.querySelectorAll('#tbLeft [data-tb]')].filter((e) => !e.hidden).map((e) => e.getAttribute('data-tb')), right: [...document.querySelectorAll('#tbActions [data-tb]')].map((e) => e.getAttribute('data-tb')), editing: document.getElementById('toolbar').classList.contains('tb-editing'), editBar: !document.getElementById('tbEditBar').hidden };
        })()`);
        assert.deepEqual(done.left, ['back', 'forward', 'reload', 'home']);
        assert.deepEqual(done.right, ['sidebar', 'music', 'screenshot', 'downloads', 'extensions', 'menu']);
        assert.equal(done.editing, false);
        assert.equal(done.editBar, false);
      });

      await check('settings toolbar editor: WYSIWYG drag/hide/add/reset syncs to the real toolbar', async () => {
        logs = [];
        await navigate('pelix://settings/#layout', `location.hash.includes('layout') && document.querySelectorAll('.tbx .tbxi').length >= 15`, 10000);
        const init = await evaluate(`(() => ({
          left: [...document.querySelectorAll('.tbx [data-tbx-zone="left"] .tbxi')].map((e) => e.getAttribute('data-tbx-id')),
          right: [...document.querySelectorAll('.tbx [data-tbx-zone="right"] .tbxi')].map((e) => e.getAttribute('data-tbx-id')),
          omni: !!document.querySelector('.tbx-omni'), grips: document.querySelectorAll('.tbx .tbxi-grip').length, xs: document.querySelectorAll('.tbx .tbxi-x').length,
          hiddenIds: [...document.querySelectorAll('.tbx-hidden .btn')].map((b) => b.getAttribute('data-add-id')), allSize: !!document.querySelector('.tbx-wrap').parentElement.querySelector('input[type=range]'),
          actions: [...document.querySelectorAll('.tbx-actions .btn')].map((b) => b.textContent.trim()),
          err: (document.querySelector('.banner.err') || {}).textContent || ''
        }))()`);
        assert.equal(init.err, '');
        assert.deepEqual(init.left, ['back', 'forward', 'reload', 'home']);
        assert.deepEqual(init.right, ['sidebar', 'music', 'screenshot', 'downloads', 'extensions', 'menu']);
        assert.equal(init.omni, true); assert.equal(init.grips, 10, 'grips for 4 left + 6 default right buttons'); assert.equal(init.xs, 10);
        assert.deepEqual(init.hiddenIds, ['history', 'bookmarks', 'passwords', 'translate', 'split'], 'only optional/extra buttons are hidden by default');
        assert.equal(init.allSize, true, 'global size slider is present');
        assert.equal(init.actions.length, 2, 'reset + edit-on-bar actions');
        const r = await evaluate(`(async () => {
          const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
          const q = (s) => document.querySelector(s); const qa = (s) => [...document.querySelectorAll(s)];
          const out = {};
          q('.tbx [data-tbx-id="music"]').click(); await sleep(200);
          out.sel = qa('.tbx .tbxi.sel').map((e) => e.getAttribute('data-tbx-id'));
          const slider = q('.tbx-inspector input[type=range]'); slider.value = '40'; slider.dispatchEvent(new Event('change', { bubbles: true }));
          for (let i = 0; i < 30; i++) { await sleep(100); if (Math.round(q('.tbx [data-tbx-id="music"]').getBoundingClientRect().width) === 40) break; }
          out.musicW = Math.round(q('.tbx [data-tbx-id="music"]').getBoundingClientRect().width);
          q('.tbx [data-tbx-id="music"] .tbxi-x').click();
          for (let i = 0; i < 30; i++) { await sleep(100); if (!q('.tbx [data-tbx-zone="right"] [data-tbx-id="music"]')) break; }
          out.hiddenHasMusic = qa('.tbx-hidden .btn').some((b) => b.getAttribute('data-add-id') === 'music');
          const add = qa('.tbx-hidden .btn').find((b) => b.getAttribute('data-add-id') === 'music'); if (add) add.click();
          for (let i = 0; i < 30; i++) { await sleep(100); if (q('.tbx [data-tbx-zone="right"] [data-tbx-id="music"]')) break; }
          out.rightAfterAdd = qa('.tbx [data-tbx-zone="right"] .tbxi').map((e) => e.getAttribute('data-tbx-id'));
          // Drag "home" before "back" in the left zone.
          const home = q('.tbx [data-tbx-id="home"]'); const back = q('.tbx [data-tbx-id="back"]');
          const dt = new DataTransfer();
          home.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
          const br = back.getBoundingClientRect();
          back.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: br.left + 2, clientY: br.top + 5 }));
          back.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: br.left + 2, clientY: br.top + 5 }));
          home.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
          for (let i = 0; i < 30; i++) { await sleep(100); const l = qa('.tbx [data-tbx-zone="left"] .tbxi').map((e) => e.getAttribute('data-tbx-id')); if (l[0] === 'home') break; }
          out.leftAfterDrag = qa('.tbx [data-tbx-zone="left"] .tbxi').map((e) => e.getAttribute('data-tbx-id'));
          out.layout = (await window.pelix.call('state.get')).state.settings.layout;
          const eob = qa('.tbx-actions .btn').find((b) => /Редактировать|Edit on/.test(b.textContent)); if (eob) eob.click();
          await sleep(250);
          return out;
        })()`);
        assert.deepEqual(r.sel, ['music']);
        assert.equal(r.musicW, 40, 'inspector size slider resizes the item');
        assert.equal(r.hiddenHasMusic, true);
        assert.deepEqual(r.rightAfterAdd, ['sidebar', 'screenshot', 'downloads', 'extensions', 'menu', 'music']);
        assert.equal(r.leftAfterDrag[0], 'home');
        assert.equal(r.layout.toolbarSizes.music, 40);
        assert.ok(await cwait(`document.getElementById('toolbar').classList.contains('tb-editing')`), 'edit-on-bar button must enable chrome edit mode');
        // Reset the panel from settings, confirm both the editor and the real chrome bar return to defaults.
        const reset = await evaluate(`(async () => {
          const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
          const btn = [...document.querySelectorAll('.tbx-actions .btn')].find((b) => /Сбросить панель|Reset toolbar/.test(b.textContent));
          if (btn) btn.click();
          for (let i = 0; i < 30; i++) { await sleep(100); const l = [...document.querySelectorAll('.tbx [data-tbx-zone="left"] .tbxi')].map((e) => e.getAttribute('data-tbx-id')); if (l.join() === 'back,forward,reload,home') break; }
          return { left: [...document.querySelectorAll('.tbx [data-tbx-zone="left"] .tbxi')].map((e) => e.getAttribute('data-tbx-id')), right: [...document.querySelectorAll('.tbx [data-tbx-zone="right"] .tbxi')].map((e) => e.getAttribute('data-tbx-id')) };
        })()`);
        assert.deepEqual(reset.left, ['back', 'forward', 'reload', 'home']);
        assert.deepEqual(reset.right, ['sidebar', 'music', 'screenshot', 'downloads', 'extensions', 'menu']);
        assert.ok(await cwait(`(() => { const l = [...document.querySelectorAll('#tbLeft [data-tb]')].filter((e) => !e.hidden).map((e) => e.getAttribute('data-tb')); const rr = [...document.querySelectorAll('#tbActions [data-tb]')].map((e) => e.getAttribute('data-tb')); return l.join() === 'back,forward,reload,home' && rr.length === 6 && rr[0] === 'sidebar' && rr[rr.length - 1] === 'menu'; })()`), 'chrome toolbar did not follow the settings reset');
        // Close edit mode from the on-bar edit bar and verify clean exit.
        await ceval(`document.querySelector('#tbEditBar [data-tbe="done"]').click()`);
        assert.ok(await cwait(`!document.getElementById('toolbar').classList.contains('tb-editing') && document.getElementById('tbEditBar').hidden`), 'Done must close edit mode');
        assert.deepEqual(logs, []);
      });

      await check('settings: new tab sidebar card exposes size slider, hidden list, reset and edit action', async () => {
        logs = [];
        await navigate('pelix://settings/#layout', `location.hash.includes('layout') && document.querySelectorAll('.tbx .tbxi').length >= 15`, 10000);
        const info = await evaluate(`(async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const findCard = () => [...document.querySelectorAll('.card')].find((c) => /Меню новой вкладки|New tab sidebar/.test((c.querySelector('h2') || {}).textContent || ''));
          const card = findCard();
          if (!card) return { found: false };
          const actions = [...card.querySelectorAll('.setting-actions .btn')].map((b) => b.textContent.trim());
          const range = card.querySelector('input[type=range]');
          const before = (await window.pelix.call('state.get')).state.settings.layout.newtabSize;
          range.value = '54'; range.dispatchEvent(new Event('change', { bubbles: true }));
          for (let i = 0; i < 30; i++) { await sleep(100); const st = await window.pelix.call('state.get'); if (st.state.settings.layout.newtabSize === 54) break; }
          const after = (await window.pelix.call('state.get')).state.settings.layout.newtabSize;
          const card2 = findCard();
          const btns = [...card2.querySelectorAll('.setting-actions .btn')];
          const range2 = card2.querySelector('input[type=range]');
          const rangeAfter = range2 ? range2.value : '';
          const hiddenNote = (card2.querySelector('.note') || {}).textContent || '';
          btns[0].click();
          for (let i = 0; i < 30; i++) { await sleep(100); const st = await window.pelix.call('state.get'); if (st.state.settings.layout.newtabSize === 44) break; }
          const final = (await window.pelix.call('state.get')).state.settings.layout.newtabSize;
          return { found: true, hasRange: !!range, actions, before, after, rangeAfter, hiddenNote, final, err: (document.querySelector('.banner.err') || {}).textContent || '' };
        })()`);
        assert.equal(info.found, true, 'new tab sidebar card must be rendered in Settings → Layout');
        assert.equal(info.err, '');
        assert.equal(info.hasRange, true);
        assert.deepEqual(info.actions, ['Сбросить меню', 'Редактировать на новой вкладке']);
        assert.equal(info.before, 44);
        assert.equal(info.after, 54, 'size slider persists the global rail button size');
        assert.equal(info.rangeAfter, '54');
        assert.equal(info.final, 44, 'reset button restores the default rail size');
        assert.deepEqual(logs, []);
      });

      // ── Extension toolbar actions & popups ───────────────────────────────
      const extBtnSel = (id) => `[data-act="ext-action"][data-id="${id}"]`;
      const clickExtAction = (id) => ceval(`document.querySelector('${extBtnSel(id)}').click()`);
      const popupStateClosed = () => cwait(`window.pelixChrome.call('state.get').then((r) => !r.state.extensionPopup)`, 6000);
      const findExtPopupTarget = async (timeout = 8000) => {
        const started = Date.now();
        while (Date.now() - started < timeout) {
          try {
            const list = await getJson(`http://127.0.0.1:${port}/json/list`);
            const t = (list || []).find((x) => /^chrome-extension:\/\/[^/]+\/popup\.html/i.test(x.url || ''));
            if (t) return t;
          } catch (_) {}
          await sleep(150);
        }
        return null;
      };
      const attachPopup = async () => {
        const t = await findExtPopupTarget();
        assert.ok(t, 'extension popup DevTools target did not appear');
        const pws = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((res, rej) => { pws.onopen = res; pws.onerror = rej; });
        let pseq = 0; const ppend = new Map(); const perrs = [];
        pws.onmessage = (ev) => {
          let msg; try { msg = JSON.parse(ev.data); } catch (_) { return; }
          if (msg.id && ppend.has(msg.id)) {
            const p = ppend.get(msg.id); ppend.delete(msg.id);
            if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result);
            return;
          }
          if (msg.method === 'Runtime.exceptionThrown') {
            const d = msg.params.exceptionDetails;
            perrs.push('[exception] ' + ((d.exception && d.exception.description) || d.text));
          } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
            perrs.push(`[log.error] ${msg.params.entry.text} ${msg.params.entry.url || ''}`);
          } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
            perrs.push('[console.error] ' + msg.params.args.map((a) => (a.value !== undefined ? a.value : a.description)).join(' '));
          }
        };
        const psend = (method, params) => new Promise((resolve, reject) => {
          const id = ++pseq;
          const timer = setTimeout(() => { if (!ppend.has(id)) return; ppend.delete(id); reject(new Error(`popup CDP ${method} timed out after 15s`)); }, 15000);
          const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
          ppend.set(id, { resolve: done(resolve), reject: done(reject) });
          pws.send(JSON.stringify({ id, method, params: params || {} }));
        });
        const peval = async (expression) => {
          const r = await psend('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
          if (r.exceptionDetails) throw new Error('popup eval failed: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
          return r.result ? r.result.value : undefined;
        };
        await psend('Runtime.enable'); await psend('Log.enable');
        return { target: t, psend, peval, perrs, close: () => { try { pws.close(); } catch (_) {} } };
      };
      const evalOnTarget = async (t, expression) => {
        const w = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((res, rej) => { w.onopen = res; w.onerror = rej; });
        try {
          return await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('target eval timed out')), 8000);
            w.onmessage = (ev) => {
              let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
              if (m.id !== 1) return;
              clearTimeout(timer);
              if (m.error) reject(new Error(JSON.stringify(m.error)));
              else resolve(m.result && m.result.result ? m.result.result.value : undefined);
            };
            w.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
          });
        } finally { try { w.close(); } catch (_) {} }
      };

      await check('extension actions: installed extensions render toolbar buttons with icons (not layout items)', async () => {
        assert.ok(await cwait(`document.querySelectorAll('#tbActions [data-act="ext-action"]').length === 2`), 'two extension action buttons must render');
        const info = await ceval(`(() => {
          const btns = [...document.querySelectorAll('#tbActions [data-act="ext-action"]')];
          const extBtn = document.querySelector('#tbActions [data-tb="extensions"]');
          return {
            ids: btns.map((b) => b.getAttribute('data-id')),
            tbAttr: btns.map((b) => b.hasAttribute('data-tb')),
            titles: btns.map((b) => b.title),
            icons: btns.map((b) => { const i = b.querySelector('img.ext-ic'); return i ? { ok: i.complete && i.naturalWidth > 0, prefix: i.src.slice(0, 22) } : null; }),
            fallback: btns.map((b) => !!b.querySelector('svg')),
            beforeExt: !!(extBtn && btns.length && btns[btns.length - 1].nextElementSibling === extBtn),
            layoutIds: [...document.querySelectorAll('#tbActions [data-tb]')].map((e) => e.getAttribute('data-tb'))
          };
        })()`);
        assert.deepEqual(info.ids, ['ext-e2e-popup', 'ext-e2e-plain']);
        assert.deepEqual(info.tbAttr, [false, false], 'extension buttons must not belong to the customizable toolbar layout');
        assert.deepEqual(info.titles, ['E2E Popup', 'E2E Plain']);
        assert.ok(info.icons[0] && info.icons[0].ok, 'action icon must load from the manifest default_icon');
        assert.match(info.icons[0].prefix, /^data:image\/png;base64,/);
        assert.equal(info.icons[1], null);
        assert.deepEqual(info.fallback, [false, true], 'extension without an icon falls back to the puzzle glyph');
        assert.equal(info.beforeExt, true, 'extension actions sit right before the Extensions button');
        assert.deepEqual(info.layoutIds, ['sidebar', 'music', 'screenshot', 'downloads', 'extensions', 'menu']);
        const st = (await ceval(`window.pelixChrome.call('state.get')`)).state;
        assert.deepEqual(st.extensionActions.map((a) => ({ id: a.id, type: a.type, title: a.title, hasPopup: a.hasPopup })), [
          { id: 'ext-e2e-popup', type: 'browser_action', title: 'E2E Popup', hasPopup: true },
          { id: 'ext-e2e-plain', type: 'browser_action', title: 'E2E Plain', hasPopup: false }
        ]);
        assert.ok(/^data:image\/png;base64,/.test(st.extensionActions[0].icon));
        assert.equal(st.extensionActions[1].icon, '');
        assert.equal(st.extensionPopup, null);
      });

      await check('extension popup: click opens a sized popup with active-tab data and closes via window.close()', async () => {
        const st0 = (await ceval(`window.pelixChrome.call('state.get')`)).state;
        const active = st0.tabs.find((t) => t.id === st0.activeTabId);
        assert.ok(active && active.url, 'active tab snapshot expected');
        await clickExtAction('ext-e2e-popup');
        const pop = await attachPopup();
        try {
          let info = null;
          for (let i = 0; i < 60; i++) {
            const txt = await pop.peval(`document.getElementById('tab') ? document.getElementById('tab').textContent : ''`);
            if (txt && txt !== 'pending' && txt !== 'no-tabs-api') { info = JSON.parse(txt); break; }
            await sleep(100);
          }
          assert.ok(info, 'popup script did not receive the chrome.tabs.query result');
          assert.equal(info.count, 1, 'active tab query returns exactly the PELIX active tab');
          assert.equal(info.active, true);
          assert.equal(info.url, active.url, 'popup sees the active PELIX tab URL');
          assert.equal(info.index, 0);
          const ui = await pop.peval(`({ title: document.title, w: window.innerWidth, h: window.innerHeight, bridge: typeof window.pelixChrome, req: typeof require, chromeTabs: !!(window.chrome && chrome.tabs) })`);
          assert.equal(ui.title, 'E2E Popup');
          assert.equal(ui.w, 280, 'popup view width must fit the content');
          assert.equal(ui.h, 140, 'popup view height must fit the content');
          assert.equal(ui.bridge, 'undefined', 'extension popup must not see the browser UI bridge');
          assert.equal(ui.req, 'undefined', 'extension popup has no Node require');
          assert.equal(ui.chromeTabs, true);
          assert.ok(await cwait(`(() => { const b = document.querySelector('${extBtnSel('ext-e2e-popup')}'); return b && b.classList.contains('open') && b.getAttribute('aria-expanded') === 'true'; })()`), 'action button did not switch to the open state');
          const st1 = (await ceval(`window.pelixChrome.call('state.get')`)).state;
          assert.equal(st1.extensionPopup && st1.extensionPopup.id, 'ext-e2e-popup');
          assert.equal(st1.extensionPopup.title, 'E2E Popup');
          assert.deepEqual(pop.perrs, [], 'popup console errors');
          // window.close() from the popup page closes the popup view and resets the button.
          await pop.peval(`(() => { setTimeout(() => document.getElementById('closeBtn').click(), 0); return true; })()`);
          assert.ok(await popupStateClosed(), 'window.close() must close the extension popup');
          assert.ok(await cwait(`!document.querySelector('${extBtnSel('ext-e2e-popup')}').classList.contains('open') && document.querySelector('${extBtnSel('ext-e2e-popup')}').getAttribute('aria-expanded') !== 'true'`), 'action button open state did not reset');
        } finally { pop.close(); }
        assert.equal(await findExtPopupTarget(600), null, 'popup target must disappear after closing');
      });

      await check('extension popup: Escape, outside click and tab switch close it', async () => {
        // Escape delivered inside the popup.
        await clickExtAction('ext-e2e-popup');
        let pop = await attachPopup();
        try {
          await pop.psend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }).catch(() => {});
        } finally { pop.close(); }
        assert.ok(await popupStateClosed(), 'Escape must close the extension popup');

        // A press in the chrome bar outside extension action buttons dismisses the popup.
        await clickExtAction('ext-e2e-popup');
        pop = await attachPopup(); pop.close();
        await ceval(`document.getElementById('tabbar').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 40, clientY: 20 }))`);
        assert.ok(await popupStateClosed(), 'outside click in chrome must close the extension popup');

        // Clicking the same action button again toggles it closed.
        await clickExtAction('ext-e2e-popup');
        pop = await attachPopup(); pop.close();
        await clickExtAction('ext-e2e-popup');
        assert.ok(await popupStateClosed(), 'second click on the action button must toggle the popup closed');

        // Tab switches close it.
        await clickExtAction('ext-e2e-popup');
        pop = await attachPopup(); pop.close();
        const st = (await ceval(`window.pelixChrome.call('state.get')`)).state;
        const orig = st.tabs.find((t) => t.isActive);
        let other = st.tabs.find((t) => !t.isActive);
        let created = null;
        if (!other) {
          await ceval(`window.pelixChrome.call('tabs.action', { cmd: 'new' })`);
          assert.ok(await popupStateClosed(), 'opening a new tab must close the extension popup');
          const st2 = (await ceval(`window.pelixChrome.call('state.get')`)).state;
          created = st2.tabs.find((t) => t.id !== orig.id);
        } else {
          await ceval(`window.pelixChrome.call('tabs.action', { cmd: 'activate', id: ${JSON.stringify(other.id)} })`);
          assert.ok(await popupStateClosed(), 'activating another tab must close the extension popup');
        }
        await ceval(`window.pelixChrome.call('tabs.action', { cmd: 'activate', id: ${JSON.stringify(orig.id)} })`);
        assert.ok(await cwait(`window.pelixChrome.call('state.get').then((r) => r.state.activeTabId === ${JSON.stringify(orig.id)})`), 'original tab must be re-activated');
        if (created) await ceval(`window.pelixChrome.call('tabs.action', { cmd: 'close', id: ${JSON.stringify(created.id)} })`);
      });

      await check('extension actions: no-popup click shows an honest toast; context menu opens the extension menu', async () => {
        await clickExtAction('ext-e2e-plain');
        let toast = '';
        for (let i = 0; i < 50; i++) {
          toast = await ceval(`(() => { const el = document.querySelector('#toasts .ctoast'); return el ? el.textContent : ''; })()`);
          if (toast && /всплывающего окна|no popup/i.test(toast)) break;
          await sleep(100);
        }
        assert.match(toast, /всплывающего окна|no popup/i, 'clicking an action without a popup must explain the Electron limitation');
        assert.ok(await cwait(`!document.querySelector('#toasts .ctoast')`, 6000), 'toast must auto-dismiss');
        const st = (await ceval(`window.pelixChrome.call('state.get')`)).state;
        assert.equal(st.extensionPopup, null, 'no popup view for an action without default_popup');

        // Right click on an extension button opens the extension menu overlay.
        await ceval(`(() => { const b = document.querySelector('${extBtnSel('ext-e2e-popup')}'); const r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2) })); return true; })()`);
        assert.ok(await cwait(`window.pelixChrome.call('state.get').then((r) => !!(r.state.overlayOpen && r.state.overlayOpen.kind === 'menu' && r.state.overlayOpen.tag === 'extension'))`), 'extension context menu did not open');
        let labels = null;
        let header = '';
        for (let i = 0; i < 40; i++) {
          try {
            const list = await getJson(`http://127.0.0.1:${port}/json/list`);
            const ot = (list || []).find((x) => /^pelix:\/\/chrome\/overlay\.html/i.test(x.url || ''));
            if (ot) {
              const got = await evalOnTarget(ot, `({ header: (document.querySelector('.ov-menu .menu-head') || {}).textContent || '', labels: [...document.querySelectorAll('.ov-menu .menu-row .m-label')].map((e) => e.textContent) })`);
              if (got && got.labels && got.labels.length) { labels = got.labels; header = got.header; break; }
            }
          } catch (_) {}
          await sleep(120);
        }
        assert.equal(header, 'PELIX E2E Popup');
        assert.equal(labels && labels.length, 4, 'enabled action menu: reload, disable, remove, manage');
        assert.match(labels[0], /Перезагрузить|Reload/);
        assert.match(labels[1], /Отключить|Disable/);
        assert.match(labels[2], /Удалить|Remove/);
        assert.match(labels[3], /Управление расширениями|Manage extensions/);
        await ceval(`window.pelixChrome.call('overlay.command', { cmd: 'close' })`);
        assert.ok(await cwait(`window.pelixChrome.call('state.get').then((r) => !r.state.overlayOpen)`), 'extension menu did not close');
      });

      await check('chrome toolbar: no console errors during customization', async () => {
        assert.deepEqual(cerrs, []);
      });
    } finally {
      try {
        await ceval(`(async () => { const done = document.querySelector('#tbEditBar [data-tbe="done"]'); if (done) done.click(); await window.pelixChrome.call('toolbar.layout', { reset: true }); return true; })()`);
      } catch (_) {}
      try { cws.close(); } catch (_) {}
    }

    // ── Easy Setup overlay, theme library and cursor themes ───────
    await check('settings: My themes and Cursor cards render with shared presets', async () => {
      logs = [];
      await send('Page.bringToFront').catch(() => {});
      await navigate('pelix://settings/#appearance', `location.hash.includes('appearance') && !!document.querySelector('.cursor-grid') && !!document.querySelector('.saved-grid')`, 10000);
      const info = await evaluate(`(() => ({
        saved: document.querySelectorAll('.saved-grid .saved-theme').length,
        add: !!document.querySelector('.saved-grid .media-add'),
        importBtn: [...document.querySelectorAll('.setting-actions .btn')].some((b) => /Импорт/.test(b.textContent)),
        cursorCards: [...document.querySelectorAll('.cursor-grid .cursor-card .cap .grow')].map((x) => x.textContent.trim()),
        active: ((document.querySelector('.cursor-grid .cursor-card.active .cap .grow') || {}).textContent || '').trim(),
        presets: document.querySelectorAll('.preset-grid:not(.saved-grid) .preset').length,
        gxPreset: [...document.querySelectorAll('.preset-grid:not(.saved-grid) .preset .nm')].some((x) => /GX/.test(x.textContent)),
        objectText: document.body.innerText.includes('[object '),
        models: !!(window.PGPresets && window.PGCursors && window.PGPresets.PRESETS.some((p) => p.id === 'gx'))
      }))()`);
      assert.equal(info.saved, 0);
      assert.equal(info.add, true);
      assert.equal(info.importBtn, true);
      assert.deepEqual(info.cursorCards, ['Системный', 'GX Стрелка', 'Клинок', 'Точка', 'Прицел']);
      assert.equal(info.active, 'Системный');
      assert.equal(info.presets, 7, 'seven ready themes including GX Minimal');
      assert.equal(info.gxPreset, true);
      assert.equal(info.objectText, false);
      assert.equal(info.models, true);
      // Visual evidence for the Appearance section lower half.
      await evaluate(`document.querySelector('.cursor-grid').scrollIntoView({ block: 'center' })`);
      await sleep(250);
      await screenshot('settings-cursor.png');
      assert.deepEqual(logs, []);
    });

    await check('settings: save, apply, overwrite and delete a My themes entry', async () => {
      logs = [];
      const set = (p, value) => evaluate(`window.pelix.call('settings.set', { path: ${JSON.stringify(p)}, value: ${JSON.stringify(value)} })`);
      const state = async () => (await evaluate(`window.pelix.call('state.get')`)).state;
      // Give the page a distinctive look to save.
      await set('theme.accent', '#123456'); await set('theme.tabStyle', 'pill'); await set('theme.density', 'compact');
      await sleep(300);
      await evaluate(`document.querySelector('.saved-grid .media-add').click()`);
      assert.ok(await waitFor(`!!document.querySelector('.modal-back form input.input')`, 4000), 'save theme prompt did not open');
      await evaluate(`(() => { const inp = document.querySelector('.modal-back form input.input'); inp.value = 'E2E Neon'; document.querySelector('.modal-back form button[type=submit]').click(); return true; })()`);
      assert.ok(await waitFor(`(() => { const el = document.querySelector('.saved-theme .nm'); return !!el && el.textContent.trim() === 'E2E Neon'; })()`, 5000), 'saved theme card did not appear');
      let st = await state();
      let list = st.settings.personalization.customThemes || [];
      assert.equal(list.length, 1);
      assert.equal(list[0].name, 'E2E Neon');
      assert.equal(list[0].theme.accent, '#123456');
      assert.equal(list[0].theme.tabStyle, 'pill');
      assert.equal(list[0].theme.density, 'compact');
      assert.ok(list[0].id.indexOf('th-') === 0 && list[0].id.length > 8, 'saved theme id format: ' + list[0].id);
      await screenshot('settings-themes.png');
      // Change the live look, then click the saved theme card to apply it back.
      await set('theme.accent', '#00ff00'); await set('theme.tabStyle', 'rounded'); await set('theme.density', 'comfortable');
      await sleep(300);
      await evaluate(`document.querySelector('.saved-theme').click()`);
      assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.settings.theme.accent === '#123456' && r.state.settings.theme.tabStyle === 'pill' && r.state.settings.theme.density === 'compact')`, 5000), 'saved theme was not applied');
      // Saving under the same name overwrites in place instead of hitting the 30-theme limit.
      await set('theme.accent', '#778899'); await sleep(250);
      await evaluate(`document.querySelector('.saved-grid .media-add').click()`);
      assert.ok(await waitFor(`!!document.querySelector('.modal-back form input.input')`, 4000), 'second save prompt did not open');
      await evaluate(`(() => { const inp = document.querySelector('.modal-back form input.input'); inp.value = 'e2e neon'; document.querySelector('.modal-back form button[type=submit]').click(); return true; })()`);
      assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => { const l = r.state.settings.personalization.customThemes || []; return l.length === 1 && l[0].theme.accent === '#778899'; })`, 5000), 'same-name save must overwrite and keep one entry');
      // Delete via the trash button + confirm dialog.
      assert.ok(await waitFor(`!!document.querySelector('.saved-row .icon-btn.danger')`, 4000), 'saved card action buttons missing');
      await evaluate(`document.querySelector('.saved-row .icon-btn.danger').click()`);
      assert.ok(await waitFor(`!!document.querySelector('.modal-back .modal .actions button[data-a="1"]')`, 4000), 'delete confirm did not open');
      await evaluate(`document.querySelector('.modal-back .modal .actions button[data-a="1"]').click()`);
      assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => (r.state.settings.personalization.customThemes || []).length === 0)`, 5000), 'theme was not removed');
      assert.ok(await waitFor(`document.querySelectorAll('.saved-theme').length === 0`, 4000), 'saved theme card did not disappear');
      assert.deepEqual(logs, []);
    });

    await check('settings: built-in and custom cursor themes apply and can be removed', async () => {
      logs = [];
      const set = (p, value) => evaluate(`window.pelix.call('settings.set', { path: ${JSON.stringify(p)}, value: ${JSON.stringify(value)} })`);
      // Built-in cursor: click the GX card.
      await evaluate(`document.querySelector('.cursor-card[title="GX Стрелка"]').click()`);
      assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.settings.personalization.cursor === 'gx') && document.body.classList.contains('pelix-cur') && document.documentElement.style.getPropertyValue('--pelix-cursor').includes('data:image/svg+xml')`, 5000), 'GX cursor did not apply to the internal page');
      const gx = await evaluate(`(() => {
        const act = document.querySelector('.cursor-card.active .cap .grow');
        return { active: act ? act.textContent.trim() : '', css: getComputedStyle(document.body).cursor, prevs: document.querySelectorAll('.cursor-hint .cursor-svg').length };
      })()`);
      assert.equal(gx.active, 'GX Стрелка');
      assert.ok(gx.css.indexOf('url("data:image/svg+xml') === 0, 'computed cursor must be the built-in SVG pointer: ' + gx.css);
      assert.equal(gx.prevs, 4);
      // Custom cursor: drop a real 1x1 PNG into the isolated profile's cursors folder, refresh the media list, select it.
      const st0 = (await evaluate(`window.pelix.call('state.get')`)).state;
      const cursorDir = path.join(st0.paths.profile, 'media', 'cursors');
      fs.mkdirSync(cursorDir, { recursive: true });
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      fs.writeFileSync(path.join(cursorDir, 'e2e-cursor.png'), png);
      const listed = await evaluate(`window.pelix.call('media.list', { kind: 'cursors', refresh: true })`);
      assert.ok(listed.ok && listed.items.some((x) => x.file === 'e2e-cursor.png' && x.url.indexOf('pelix-media://p/cursors/') === 0), 'cursor media list must expose the imported PNG');
      await set('personalization.cursor', 'e2e-cursor.png');
      assert.ok(await waitFor(`document.querySelectorAll('.cursor-grid .cursor-card').length === 6 && document.documentElement.style.getPropertyValue('--pelix-cursor').includes('pelix-media://p/cursors/e2e-cursor.png')`, 5000), 'custom cursor card/pointer did not apply');
      const custom = await evaluate(`(() => {
        const act = document.querySelector('.cursor-card.active .cap .grow');
        return { active: act ? act.textContent.trim() : '', hasRemove: !!document.querySelector('.cursor-card .rm'), css: getComputedStyle(document.body).cursor };
      })()`);
      assert.equal(custom.active, 'e2e-cursor');
      assert.equal(custom.hasRemove, true);
      assert.ok(custom.css.includes('pelix-media://p/cursors/e2e-cursor.png'), 'computed custom cursor: ' + custom.css);
      // Remove it through the card's trash button: file is deleted and pointer returns to system.
      await evaluate(`document.querySelector('.cursor-card .rm').click()`);
      assert.ok(await waitFor(`!!document.querySelector('.modal-back .modal .actions button[data-a="1"]')`, 4000), 'cursor delete confirm did not open');
      await evaluate(`document.querySelector('.modal-back .modal .actions button[data-a="1"]').click()`);
      assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.settings.personalization.cursor === 'system')`, 5000), 'cursor must fall back to system after removing the active custom file');
      assert.ok(await waitFor(`!document.body.classList.contains('pelix-cur') && document.querySelectorAll('.cursor-grid .cursor-card').length === 5`, 4000), 'system cursor did not restore');
      assert.equal(fs.existsSync(path.join(cursorDir, 'e2e-cursor.png')), false, 'removed cursor file must be deleted');
      assert.deepEqual(logs, []);
    });

    // Overlay target: lives hidden from startup, connect to drive the Easy Setup panel.
    let overlayTarget = null;
    for (let i = 0; i < 40 && !overlayTarget; i++) {
      try {
        const list = await getJson(`http://127.0.0.1:${port}/json/list`);
        overlayTarget = list.find((x) => /pelix:\/\/chrome\/overlay\.html/i.test(x.url));
      } catch (_) {}
      if (!overlayTarget) await sleep(150);
    }
    assert.ok(overlayTarget, 'overlay DevTools target not found');
    const ows = new WebSocket(overlayTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ows.onopen = res; ows.onerror = rej; });
    let oseq = 0; const opend = new Map(); const oerrs = [];
    ows.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg.id && opend.has(msg.id)) {
        const p = opend.get(msg.id); opend.delete(msg.id);
        if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        oerrs.push('[exception] ' + ((d.exception && d.exception.description) || d.text));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        oerrs.push('[log.error] ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        oerrs.push('[console.error] ' + msg.params.args.map((a) => (a.value !== undefined ? a.value : a.description)).join(' '));
      }
    };
    const osend = (method, params) => new Promise((resolve, reject) => {
      const id = ++oseq;
      const timer = setTimeout(() => {
        if (!opend.has(id)) return;
        opend.delete(id);
        reject(new Error(`overlay CDP ${method} timed out after 30s`));
      }, 30000);
      const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
      opend.set(id, { resolve: done(resolve), reject: done(reject) });
      ows.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const oeval = async (expression) => {
      const r = await osend('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('overlay eval failed: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
      return r.result ? r.result.value : undefined;
    };
    const owait = async (expression, timeout = 6000) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        try { if (await oeval(expression)) return true; } catch (_) {}
        await sleep(120);
      }
      return false;
    };
    try {
      await osend('Runtime.enable'); await osend('Log.enable'); await osend('Page.enable');

      await check('Easy Setup overlay: opens from the Easy Setup action and renders the quick controls', async () => {
        logs = []; oerrs.length = 0;
        const opened = await evaluate(`window.pelix.call('action', { id: 'easySetup' })`);
        assert.ok(opened && opened.ok, 'easySetup action call failed');
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => !!r.state.overlayOpen && r.state.overlayOpen.kind === 'setup')`, 5000), 'overlayOpen must report the setup panel');
        assert.ok(await owait(`(() => {
          const p = document.querySelector('.ov-setup');
          return !!p && document.querySelectorAll('.st-presets .st-preset').length === 7
            && document.querySelectorAll('.st-swatches .st-swatch').length === 6
            && document.querySelectorAll('.st-segbtn').length === 5
            && document.querySelectorAll('.st-chips .st-chip').length === 6
            && document.querySelectorAll('.st-walls .st-wall').length === 9
            && !!document.querySelector('.st-foot [data-st-reset]');
        })()`, 6000), 'Easy Setup controls did not render');
        const info = await oeval(`(() => {
          const p = document.querySelector('.ov-setup'); const r = p.getBoundingClientRect();
          return {
            w: Math.round(r.width), h: Math.round(r.height),
            title: (p.querySelector('.st-title') || {}).textContent,
            badge: (p.querySelector('.st-badge') || {}).textContent,
            presets: [...p.querySelectorAll('.st-preset-nm')].map((x) => x.textContent.trim()),
            walls: [...p.querySelectorAll('.st-wall-nm')].map((x) => x.textContent.trim()),
            wallNoneIcon: !!(p.querySelector('.st-wall.none .st-wall-ic svg') || p.querySelector('.st-wall.none .st-wall-ic span')),
            liveThumbs: [...p.querySelectorAll('.st-wall.live')].map((x) => Math.round(x.getBoundingClientRect().height)),
            objectText: p.innerText.includes('[object '),
            bg: getComputedStyle(p).backgroundColor,
            overflow: getComputedStyle(p.querySelector('.st-body')).overflowY
          };
        })()`);
        assert.equal(info.title, 'Быстрая настройка');
        assert.equal(info.badge, 'GX');
        assert.ok(info.w >= 320 && info.w <= 392, 'panel width (' + info.w + ')');
        assert.ok(info.h >= 340 && info.h <= 730, 'panel height (' + info.h + ')');
        assert.ok(info.presets.includes('GX Минимал'), 'presets: ' + info.presets.join(', '));
        assert.equal(info.walls.length, 9);
        assert.ok(info.walls.includes('Без обоев'));
        assert.equal(info.wallNoneIcon, true, 'no-wallpaper tile shows its icon');
        assert.ok(info.liveThumbs.every((h) => h >= 30), 'live wallpaper thumbs need a real size: ' + info.liveThumbs.join(','));
        assert.equal(info.objectText, false);
        assert.equal(info.overflow, 'auto');
        assert.notEqual(info.bg, 'rgba(0, 0, 0, 0)', 'panel must have a surface background');
        const shot = await osend('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(RESULTS, 'easy-setup.png'), Buffer.from(shot.data, 'base64'));
        assert.deepEqual(logs, []);
        assert.deepEqual(oerrs, []);
      });

      await check('Easy Setup overlay: GX preset, accent, shape, glow and wallpaper apply live inside the open panel', async () => {
        logs = []; oerrs.length = 0;
        await oeval(`document.querySelector('.st-preset[data-st-preset="gx"]').click()`);
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => {
          const s = r.state.settings, t = s.theme;
          return t.accent === '#ff2a3d' && t.tabStyle === 'square' && t.density === 'compact' && t.radius === 2 && t.blur === false && s.startPage.wallpaper.type === 'builtin' && s.startPage.wallpaper.value === 'carbon-pulse';
        })`, 6000), 'GX preset patch was not applied');
        assert.ok(await owait(`!!document.querySelector('.st-preset[data-st-preset="gx"].active') && !!document.querySelector('.st-wall[data-st-wall="carbon-pulse"].active')`, 5000), 'Easy Setup did not refresh to the active GX preset');
        await oeval(`document.querySelector('.st-wall[data-st-wall="eclipse"]').click()`);
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.settings.startPage.wallpaper.type === 'live' && r.state.settings.startPage.wallpaper.value === 'eclipse')`, 5000), 'live wallpaper tile did not apply');
        assert.ok(await owait(`!!document.querySelector('.st-wall[data-st-wall="eclipse"].active')`, 4000), 'live wallpaper tile did not become active');
        await oeval(`document.querySelector('.st-swatch[data-st-accent="blue"]').click()`);
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => { const t = r.state.settings.theme; return t.accent === '#3b82f6' && t.accent2 === '#60a5fa' && t.glow === '#3b82f6'; })`, 5000), 'accent swatch did not apply');
        assert.ok(await owait(`!!document.querySelector('.st-swatch[data-st-accent="blue"].active')`, 4000), 'accent swatch did not become active');
        await oeval(`document.querySelector('.st-segbtn[data-st-seg="density"][data-val="comfortable"]').click()`);
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.settings.theme.density === 'comfortable')`, 5000), 'density segment did not apply');
        await oeval(`document.querySelector('.st-segbtn[data-st-seg="tabStyle"][data-val="pill"]').click()`);
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.settings.theme.tabStyle === 'pill')`, 5000), 'tab style segment did not apply');
        assert.ok(await owait(`!!document.querySelector('.st-segbtn[data-st-seg="tabStyle"][data-val="pill"].active')`, 4000), 'tab style segment did not become active');
        await oeval(`document.querySelector('.st-chip[data-st-tg="glow"]').click()`);
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.settings.theme.glowStrength === 0)`, 5000), 'glow chip did not turn glow off');
        assert.ok(await owait(`!document.querySelector('.st-chip[data-st-tg="glow"]').classList.contains('active')`, 4000), 'glow chip stayed active at zero strength');
        await oeval(`document.querySelector('.st-chip[data-st-tg="glow"]').click()`);
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.settings.theme.glowStrength === 0.55)`, 5000), 'glow chip did not restore glow');
        // Reset returns to the first full preset (crimson): palette + shape, wallpaper untouched.
        await oeval(`document.querySelector('.st-foot [data-st-reset]').click()`);
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => { const t = r.state.settings.theme; return t.bg === '#07070a' && t.tabStyle === 'rounded' && t.density === 'comfortable' && t.radius === 10 && t.blur === true && t.accent === '#ff2a3d'; })`, 6000), 'reset did not apply the default crimson preset');
        assert.ok(await owait(`!!document.querySelector('.st-preset[data-st-preset="crimson"].active') && !document.querySelector('.st-preset[data-st-preset="gx"].active')`, 4000), 'reset did not refresh the active preset mark');
        assert.deepEqual(logs, []);
        assert.deepEqual(oerrs, []);
      });

      await check('Easy Setup overlay: "All settings" closes the panel and opens Settings → Appearance', async () => {
        logs = []; oerrs.length = 0;
        await oeval(`document.querySelector('.st-foot [data-ov="st-settings"]').click()`);
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.overlayOpen === null)`, 5000), 'overlay must close when opening Settings');
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => { const t = (r.state.tabs || []).find((x) => x.id === r.state.activeTabId); return !!t && String(t.url).indexOf('pelix://settings/#appearance') === 0; })`, 6000), 'Settings #appearance must become the active tab');
        assert.ok(await waitFor(`window.pelix.call('state.get').then((r) => r.state.overlayOpen === null)`, 1000));
        assert.deepEqual(logs, []);
        assert.deepEqual(oerrs, []);
      });
    } finally {
      try { ows.close(); } catch (_) {}
    }
  } catch (err) {
    failed++;
    results.push('FATAL ' + (err && err.stack || err));
  } finally {
    try { if (ws) ws.close(); } catch (_) {}
    if (child.pid) await killTree(child.pid);
    await sleep(400);
  }

  console.log(results.join('\n'));
  console.log(`\n${results.filter((x) => x.startsWith('PASS')).length} passed, ${failed} failed`);
  if (failed) console.log('app stderr (tail):\n' + stderr.slice(-1200));
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
