'use strict';
const fs = require('fs');
const path = require('path');

/** Small local rotating logger. Never sends data anywhere. */
class Logger {
  constructor(dir, name = 'main.log', maxBytes = 1024 * 1024) {
    this.dir = dir;
    this.file = path.join(dir, name);
    this.maxBytes = maxBytes;
    this.ready = false;
    try { fs.mkdirSync(dir, { recursive: true }); this.ready = true; } catch (_) { this.ready = false; }
    this.rotateIfNeeded();
  }

  rotateIfNeeded() {
    try {
      if (!fs.existsSync(this.file)) return;
      const stat = fs.statSync(this.file);
      if (stat.size > this.maxBytes) {
        const old = `${this.file}.1`;
        try { if (fs.existsSync(old)) fs.unlinkSync(old); } catch (_) { /* ignore */ }
        fs.renameSync(this.file, old);
      }
    } catch (_) { /* logging must never crash the app */ }
  }

  _write(level, args) {
    const text = args.map((a) => {
      if (a instanceof Error) return a.stack || a.message;
      if (typeof a === 'object') { try { return JSON.stringify(a); } catch (_) { return String(a); } }
      return String(a);
    }).join(' ');
    const line = `[${new Date().toISOString()}] [${level}] ${text}\n`;
    if (level === 'ERROR') console.error(line.trimEnd()); else console.log(line.trimEnd());
    if (!this.ready) return;
    try {
      fs.appendFileSync(this.file, line, 'utf8');
      this.rotateIfNeeded();
    } catch (_) { /* ignore */ }
  }
  info(...a) { this._write('INFO', a); }
  warn(...a) { this._write('WARN', a); }
  error(...a) { this._write('ERROR', a); }
  debug(...a) { if (process.env.PELIX_DEBUG) this._write('DEBUG', a); }
}

let instance = null;
function initLogger(dir) { instance = new Logger(dir); return instance; }
function log() {
  if (!instance) instance = new Logger(path.join(process.cwd(), 'logs'));
  return instance;
}

module.exports = { Logger, initLogger, log };
