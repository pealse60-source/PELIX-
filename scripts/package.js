'use strict';
// Packages PELIX into dist/PELIX-win32-x64 with @electron/packager.
// Invoked by scripts/package.ps1; can also be run directly: node scripts/package.js
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// extract-zip@2 (used by @electron/packager 18 to unpack the cached Electron zip) never settles its
// promise on Node 26. On Windows the built-in bsdtar (tar.exe) unpacks the same zip just fine, so the
// packager's extract-zip dependency is replaced in-process before the packager is loaded.
if (process.platform === 'win32') {
  try {
    const probe = spawnSync('tar.exe', ['--version'], { stdio: 'ignore', windowsHide: true });
    if (probe.status === 0) {
      const packagerEntry = require.resolve('@electron/packager');
      const extractor = require.resolve('extract-zip', { paths: [path.dirname(packagerEntry)] });
      const tarExtract = (zipPath, opts) => new Promise((resolve, reject) => {
        try {
          const dir = (opts && opts.dir) || process.cwd();
          fs.mkdirSync(dir, { recursive: true });
          const r = spawnSync('tar.exe', ['-xf', zipPath, '-C', dir], { stdio: 'ignore', windowsHide: true });
          if (r.error) reject(r.error);
          else if (r.status !== 0) reject(new Error(`tar.exe exited with code ${r.status}`));
          else resolve();
        } catch (err) { reject(err); }
      });
      require.cache[extractor] = { id: extractor, filename: extractor, loaded: true, exports: tarExtract };
    }
  } catch (_) { /* fall back to the bundled extractor */ }
}

const { packager } = require('@electron/packager');

const ROOT = path.join(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const OUT = path.join(ROOT, 'dist');

// Everything the packaged app does not need at runtime. Paths are relative to the project root, '/'-separated.
const IGNORE = [
  /^\/\.tools($|\/)/,
  /^\/\.git($|\/)/,
  /^\/node_modules($|\/)/,
  /^\/dist($|\/)/,
  /^\/out($|\/)/,
  /^\/release($|\/)/,
  /^\/docs($|\/)/,
  /^\/tests($|\/)/,
  /^\/test-results($|\/)/,
  /^\/scripts($|\/)/,
  /^\/installer($|\/)/,
  /^\/(AGENTS|ROADMAP|TASKS)\.md$/,
  /^\/\.gitignore$/,
  /^\/package-lock\.json$/,
  /\.log$/,
  /^\/.*\.tmp$/
];

async function main() {
  const appPaths = await packager({
    dir: ROOT,
    out: OUT,
    overwrite: true,
    platform: 'win32',
    arch: 'x64',
    name: 'PELIX',
    executableName: 'PELIX',
    appVersion: pkg.version,
    buildVersion: pkg.version,
    icon: path.join(ROOT, 'assets', 'brand', 'pelix-icon.ico'),
    asar: false,
    prune: true,
    ignore: IGNORE,
    win32metadata: {
      CompanyName: 'PELIX',
      FileDescription: 'PELIX — приватный браузер для Windows',
      ProductName: 'PELIX',
      OriginalFilename: 'PELIX.exe',
      InternalName: 'PELIX'
    }
  });
  const appDir = appPaths[0];
  const mustExist = [
    'PELIX.exe',
    'resources/app/package.json',
    'resources/app/main/main.js',
    'resources/app/renderer/internal/newtab.html',
    'resources/app/locales/ru.json',
    'resources/app/locales/en.json',
    'resources/app/helpers/bin/Pelix.SysHelper.exe',
    'resources/app/helpers/bin/Pelix.GameWatcher.exe',
    'resources/app/assets/brand/pelix-icon.ico',
    'resources/app/assets/brand/original/pelix-logo-original.png'
  ];
  for (const rel of mustExist) {
    if (!fs.existsSync(path.join(appDir, rel))) throw new Error('packaged output is missing ' + rel);
  }
  const size = (dir) => {
    let total = 0;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      total += e.isDirectory() ? size(p) : fs.statSync(p).size;
    }
    return total;
  };
  console.log('packaged:', appDir);
  console.log('size:', (size(appDir) / 1048576).toFixed(1) + ' MB');
}

main().catch((err) => { console.error(err && err.stack || err); process.exit(1); });
