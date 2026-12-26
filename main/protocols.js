'use strict';
// Custom schemes:
//   pelix://chrome/…      → renderer/chrome (privileged UI session only)
//   pelix://overlay/…     → renderer/overlay (privileged UI session only)
//   pelix://splash/…      → renderer/splash (privileged UI session only, startup splash window)
//   pelix://shared/…      → renderer/shared
//   pelix://assets/…      → assets/
//   pelix://<page>/       → renderer/internal/<page>.html (newtab, settings, downloads, …)
//   pelix-media://p/…     → <profile>/media/… with HTTP Range support (user wallpapers, sounds, cursors)
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Readable } = require('stream');
const { protocol } = require('electron');
const { log } = require('./logger');

const ROOT = path.join(__dirname, '..');
const RENDERER = path.join(ROOT, 'renderer');
const ASSETS = path.join(ROOT, 'assets');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.bmp': 'image/bmp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.otf': 'font/otf', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.mp4': 'video/mp4', '.webm': 'video/webm', '.cur': 'image/x-icon',
  '.ani': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8'
};

const INTERNAL_PAGES = new Set(['newtab', 'settings', 'downloads', 'history', 'bookmarks', 'monitor', 'blocked', 'error', 'passwords']);

function mimeFor(file) { return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'; }

function safeJoin(base, rel) {
  const cleaned = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(base, cleaned);
  const baseResolved = path.resolve(base);
  if (resolved !== baseResolved && !resolved.startsWith(baseResolved + path.sep)) return null;
  return resolved;
}

function textResponse(status, text, extra = {}) {
  return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...extra } });
}

async function fileResponse(file, { cache = 'no-cache', range = null, download = false } = {}) {
  let stat;
  try { stat = await fsp.stat(file); } catch (_) { return textResponse(404, 'Not found'); }
  if (!stat.isFile()) return textResponse(404, 'Not found');
  const type = mimeFor(file);
  const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': cache, 'access-control-allow-origin': '*' };
  if (download) headers['content-disposition'] = `attachment; filename="${path.basename(file).replace(/"/g, '')}"`;
  const size = stat.size;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (m) {
      let start, end;
      if (m[1] === '' && m[2] !== '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
      else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2])); }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
        return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
      }
      const stream = fs.createReadStream(file, { start, end });
      return new Response(Readable.toWeb(stream), {
        status: 206,
        headers: { ...headers, 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${size}` }
      });
    }
  }
  const stream = fs.createReadStream(file);
  return new Response(Readable.toWeb(stream), { status: 200, headers: { ...headers, 'content-length': String(size) } });
}

function decodePath(pathname) {
  try { return decodeURIComponent(pathname); } catch (_) { return pathname; }
}

/** Build the pelix:// handler for a session. `ui` sessions may load chrome/overlay. */
function makeAppHandler({ ui = false } = {}) {
  return async (request) => {
    try {
      const url = new URL(request.url);
      const host = url.hostname.toLowerCase();
      const rel = decodePath(url.pathname);

      if (host === 'chrome' || host === 'overlay' || host === 'splash' || host === 'accounts') {
        if (!ui) return textResponse(403, 'Forbidden');
        const base = path.join(RENDERER, host);
        let sub = rel.replace(/^\/+/, '');
        // The overlay layer lives on the chrome origin (`pelix://chrome/overlay.html`, `pelix://chrome/ov/…`)
        // so that with process-per-site the chrome bar, side panel and overlay share ONE renderer process
        // instead of keeping a separate always-on renderer just for the (mostly hidden) overlay.
        if (host === 'chrome' && (sub === 'overlay.html' || sub.startsWith('ov/'))) {
          const rest = sub === 'overlay.html' ? 'index.html' : sub.slice(3);
          const ovFile = safeJoin(path.join(RENDERER, 'overlay'), rest);
          if (!ovFile) return textResponse(403, 'Forbidden');
          return await fileResponse(ovFile, { cache: 'no-cache' });
        }
        if (sub === '' ) sub = 'index.html';
        const file = safeJoin(base, sub);
        if (!file) return textResponse(403, 'Forbidden');
        return await fileResponse(file, { cache: 'no-cache' });
      }

      if (host === 'shared') {
        const file = safeJoin(path.join(RENDERER, 'shared'), rel.replace(/^\/+/, ''));
        if (!file) return textResponse(403, 'Forbidden');
        return await fileResponse(file, { cache: 'no-cache' });
      }

      if (host === 'assets') {
        const file = safeJoin(ASSETS, rel.replace(/^\/+/, ''));
        if (!file) return textResponse(403, 'Forbidden');
        return await fileResponse(file, { cache: 'public, max-age=3600', range: request.headers.get('range') });
      }

      // Shared internal assets (e.g. pelix://internal/internal.css) referenced by every internal page.
      if (host === 'internal') {
        if (ui) return textResponse(404, 'Not found');
        const file = safeJoin(path.join(RENDERER, 'internal'), rel.replace(/^\/+/, ''));
        if (!file) return textResponse(403, 'Forbidden');
        return await fileResponse(file, { cache: 'no-cache' });
      }

      if (INTERNAL_PAGES.has(host)) {
        if (ui) return textResponse(404, 'Not found');
        let sub = rel.replace(/^\/+/, '');
        if (sub === '' || sub === 'index.html') sub = `${host}.html`;
        // Only the page's own html is served from the internal root; everything else lives under shared/assets.
        const file = safeJoin(path.join(RENDERER, 'internal'), sub);
        if (!file) return textResponse(403, 'Forbidden');
        return await fileResponse(file, { cache: 'no-cache' });
      }

      return textResponse(404, 'Not found');
    } catch (err) {
      log().warn('pelix protocol error', err && err.message);
      return textResponse(500, 'Internal error');
    }
  };
}

function makeMediaHandler({ getCtx } = {}) {
  return async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname.toLowerCase() !== 'p') return textResponse(404, 'Not found');
      const ctx = getCtx && getCtx();
      if (!ctx) return textResponse(404, 'Not found');
      const rel = decodePath(url.pathname).replace(/^\/+/, '');
      const file = safeJoin(path.join(ctx.dir, 'media'), rel);
      if (!file) return textResponse(403, 'Forbidden');
      const download = url.searchParams.get('download') === '1';
      return await fileResponse(file, { cache: 'no-cache', range: request.headers.get('range'), download });
    } catch (err) {
      log().warn('pelix-media protocol error', err && err.message);
      return textResponse(500, 'Internal error');
    }
  };
}

function registerSchemes() {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'pelix', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
    { scheme: 'pelix-media', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
  ]);
}

const attached = new WeakSet();

/** Attach both custom schemes to a session. Idempotent. */
function attachProtocols(ses, { ui = false, getCtx = null } = {}) {
  if (!ses || attached.has(ses)) return;
  attached.add(ses);
  try {
    ses.protocol.handle('pelix', makeAppHandler({ ui }));
    ses.protocol.handle('pelix-media', makeMediaHandler({ getCtx }));
  } catch (err) {
    log().error('attachProtocols failed', err && err.message);
  }
}

module.exports = { registerSchemes, attachProtocols, INTERNAL_PAGES, MIME, safeJoin };
