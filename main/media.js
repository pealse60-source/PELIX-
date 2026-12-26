'use strict';
// User media library: custom wallpapers, sounds and cursors stored in <profile>/media/<kind>/.
const fs = require('fs');
const path = require('path');

const KINDS = ['wallpapers', 'sounds', 'cursors'];
const RULES = {
  wallpapers: { exts: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif', '.mp4', '.webm', '.m4v'], maxBytes: 200 * 1024 * 1024 },
  sounds: { exts: ['.wav', '.mp3', '.ogg', '.oga', '.m4a', '.flac'], maxBytes: 20 * 1024 * 1024 },
  cursors: { exts: ['.cur', '.ani', '.png'], maxBytes: 4 * 1024 * 1024 }
};

class MediaLibrary {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
  }

  dir(kind) {
    const k = KINDS.includes(kind) ? kind : 'wallpapers';
    return path.join(this.ctx.dir, 'media', k);
  }

  mediaUrl(kind, file) {
    return `pelix-media://p/${kind}/${encodeURIComponent(file)}`;
  }

  list(kind, { refresh = false } = {}) {
    const k = KINDS.includes(kind) ? kind : 'wallpapers';
    if (!refresh && this.cache.has(k)) return this.cache.get(k).map((x) => ({ ...x }));
    const dir = this.dir(k);
    const out = [];
    try {
      fs.mkdirSync(dir, { recursive: true });
      for (const file of fs.readdirSync(dir)) {
        const full = path.join(dir, file);
        let stat;
        try { stat = fs.statSync(full); } catch (_) { continue; }
        if (!stat.isFile()) continue;
        if (!RULES[k].exts.includes(path.extname(file).toLowerCase())) continue;
        out.push({ name: file.replace(/\.[^.]+$/, ''), file, url: this.mediaUrl(k, file), size: stat.size, mtime: Math.round(stat.mtimeMs) });
      }
    } catch (_) { /* empty */ }
    out.sort((a, b) => a.name.localeCompare(b.name));
    this.cache.set(k, out);
    return out.map((x) => ({ ...x }));
  }

  refresh(kind) { return this.list(kind, { refresh: true }); }

  /** Copy external files into the library. Returns {imported:[…], skipped:[{file, reason}]}. */
  import(kind, files) {
    const k = KINDS.includes(kind) ? kind : 'wallpapers';
    const rule = RULES[k];
    const dir = this.dir(k);
    fs.mkdirSync(dir, { recursive: true });
    const imported = [], skipped = [];
    for (const src of files || []) {
      try {
        const base = path.basename(String(src));
        const ext = path.extname(base).toLowerCase();
        if (!rule.exts.includes(ext)) { skipped.push({ file: base, reason: 'type' }); continue; }
        const stat = fs.statSync(src);
        if (!stat.isFile() || stat.size > rule.maxBytes) { skipped.push({ file: base, reason: 'size' }); continue; }
        let stem = base.slice(0, base.length - ext.length).replace(/[<>:"|?*\u0000-\u001f]/g, '_').trim() || k;
        let target = path.join(dir, `${stem}${ext}`);
        let n = 1;
        while (fs.existsSync(target)) {
          const same = (() => { try { return fs.readFileSync(target).equals(fs.readFileSync(src)); } catch (_) { return false; } })();
          if (same) break;
          target = path.join(dir, `${stem}-${n}${ext}`);
          n++;
        }
        if (!fs.existsSync(target)) fs.copyFileSync(src, target);
        imported.push(path.basename(target));
      } catch (err) { skipped.push({ file: path.basename(String(src)), reason: err.message }); }
    }
    this.refresh(k);
    return { imported, skipped };
  }

  remove(kind, file) {
    const k = KINDS.includes(kind) ? kind : 'wallpapers';
    const safe = path.basename(String(file || ''));
    if (!safe || safe !== String(file || '')) return { ok: false, error: 'invalid_name' };
    const full = path.join(this.dir(k), safe);
    try {
      if (fs.existsSync(full)) fs.unlinkSync(full);
    } catch (err) { return { ok: false, error: err.message }; }
    this.refresh(k);
    return { ok: true };
  }
}

module.exports = { MediaLibrary, KINDS, RULES };
