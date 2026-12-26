'use strict';
/* Rasterizes an SVG wallpaper to PNG with Electron (hidden window, no visible UI).
   Usage: electron scripts/render-wallpaper.js <in.svg> <out.png> [width] [height] [thumb.png] */
const { app, BrowserWindow, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(process.argv.findIndex((a) => /render-wallpaper\.js$/.test(a)) + 1);
const inFile = path.resolve(args[0] || '');
const outFile = path.resolve(args[1] || '');
const W = Number(args[2]) || 1920;
const H = Number(args[3]) || 1080;
const thumbFile = args[4] ? path.resolve(args[4]) : '';

app.disableHardwareAcceleration();
Menu.setApplicationMenu(null);
app.whenReady().then(async () => {
  try {
    const svg = fs.readFileSync(inFile, 'utf8');
    const html = `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:#050103;overflow:hidden;width:${W}px;height:${H}px}img{display:block;width:${W}px;height:${H}px;object-fit:cover}</style></head><body><img src="data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}"></body></html>`;
    const tmp = path.join(os.tmpdir(), `pelix-wallpaper-${process.pid}.html`);
    fs.writeFileSync(tmp, html, 'utf8');
    const win = new BrowserWindow({
      show: false, width: W, height: H, useContentSize: true, frame: false,
      webPreferences: { offscreen: true, javascript: false, sandbox: true }
    });
    win.setContentSize(W, H);
    await new Promise((r) => setTimeout(r, 350));
    await win.loadFile(tmp);
    await new Promise((r) => setTimeout(r, 900));
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: W, height: H });
    const png = img.toPNG();
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, png);
    console.log('rendered', outFile, img.getSize(), png.length, 'bytes');
    if (thumbFile) {
      const thumb = img.resize({ width: 480, height: 270, quality: 'best' }).toPNG();
      fs.mkdirSync(path.dirname(thumbFile), { recursive: true });
      fs.writeFileSync(thumbFile, thumb);
      console.log('thumb', thumbFile, thumb.length, 'bytes');
    }
    try { fs.unlinkSync(tmp); } catch (_) {}
    win.destroy();
    app.exit(0);
  } catch (err) {
    console.error('render failed:', err && err.stack || err);
    app.exit(1);
  }
});
