'use strict';
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

/** Merge persisted values over defaults. Arrays and primitives are replaced. */
function deepMerge(base, override) {
  if (override === undefined) return clone(base);
  if (!isPlainObject(base) || !isPlainObject(override)) return clone(override);
  const out = {};
  for (const key of Object.keys(base)) out[key] = clone(base[key]);
  for (const key of Object.keys(override)) {
    if (isPlainObject(base[key]) && isPlainObject(override[key])) out[key] = deepMerge(base[key], override[key]);
    else out[key] = clone(override[key]);
  }
  return out;
}

/** Resolve a dotted path like "layout.sidebar.visible" inside an object. */
function getPath(obj, dotted, fallback) {
  const parts = String(dotted).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return fallback;
    cur = cur[p];
  }
  return cur === undefined ? fallback : cur;
}

function setPath(obj, dotted, value) {
  const parts = String(dotted).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!isPlainObject(cur[p])) cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
  return obj;
}

/** Atomic JSON write: write to a unique temp file in the same directory, fsync, then rename. */
function atomicWriteJson(file, data) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const text = JSON.stringify(data, null, 2);
  let fd;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, text, 'utf8');
    try { fs.fsyncSync(fd); } catch (_) { /* best effort */ }
    fs.closeSync(fd);
    fd = undefined;
    try {
      fs.renameSync(tmp, file);
    } catch (err) {
      // Windows can transiently refuse a rename (indexer/antivirus). Fall back to copy + unlink.
      fs.copyFileSync(tmp, file);
      try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ }
    }
  } catch (err) {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) { /* ignore */ } }
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) { /* ignore */ }
    throw err;
  }
}

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return clone(fallback);
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return clone(fallback);
    return JSON.parse(raw);
  } catch (err) {
    try {
      if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.corrupt-${Date.now()}.bak`);
    } catch (_) { /* ignore */ }
    return clone(fallback);
  }
}

/** Observable JSON store with defaults and atomic persistence. */
class JsonStore extends EventEmitter {
  constructor(file, defaults = {}, options = {}) {
    super();
    this.file = file;
    this.defaults = clone(defaults);
    this.autosaveMs = options.autosaveMs === undefined ? 300 : options.autosaveMs;
    this.data = deepMerge(this.defaults, readJson(file, this.defaults));
    this._timer = null;
  }

  get(dotted, fallback) {
    return dotted === undefined ? this.data : getPath(this.data, dotted, fallback);
  }

  set(dotted, value, opts = {}) {
    const old = getPath(this.data, dotted);
    setPath(this.data, dotted, value);
    this.emit('change', dotted, value, old);
    this.emit('changed', this.data);
    if (opts.immediate) this.save();
    else this.scheduleSave();
    return value;
  }

  replace(data) {
    this.data = deepMerge(this.defaults, data);
    this.emit('changed', this.data);
    this.scheduleSave();
  }

  scheduleSave() {
    if (!this.autosaveMs) return;
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      try { this.save(); } catch (err) { this.emit('error', err); }
    }, this.autosaveMs);
    if (this._timer.unref) this._timer.unref();
  }

  save() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    atomicWriteJson(this.file, this.data);
  }

  flush() { this.save(); }
}

function debounce(fn, ms) {
  let timer = null;
  const wrapped = (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; fn(...args); }, ms);
    if (timer.unref) timer.unref();
  };
  wrapped.cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
  wrapped.flush = (...args) => { if (timer) { clearTimeout(timer); timer = null; } fn(...args); };
  return wrapped;
}

module.exports = { JsonStore, atomicWriteJson, readJson, deepMerge, clone, getPath, setPath, debounce, isPlainObject };
