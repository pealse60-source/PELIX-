'use strict';
// Downloads and caches public filter lists. Network access is explicit here and documented in docs/NETWORK.md.
const fs = require('fs');
const path = require('path');
const { FilterEngine } = require('./engine');
const { log } = require('../logger');

const FILTER_SOURCES = [
  {
    id: 'easylist',
    title: 'EasyList',
    url: 'https://easylist.to/easylist/easylist.txt',
    license: 'LGPL-3.0 / CC BY-SA 3.0',
    homepage: 'https://easylist.to/'
  },
  {
    id: 'easyprivacy',
    title: 'EasyPrivacy',
    url: 'https://easylist.to/easylist/easyprivacy.txt',
    license: 'GPL-3.0 / CC BY-SA 3.0',
    homepage: 'https://easylist.to/'
  }
];
const URLHAUS_URL = 'https://urlhaus.abuse.ch/downloads/hostfile/';
const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 30000;

async function fetchText(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'PELIX/1.0 (browser filter list updater)' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 64) throw new Error('пустой ответ');
    return buf.toString('utf8');
  } finally {
    clearTimeout(timer);
  }
}

function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  try { fs.renameSync(tmp, file); } catch (_) { fs.copyFileSync(tmp, file); try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ } }
}

class FilterListManager {
  constructor(dir) {
    this.dir = dir;
    this.engine = new FilterEngine();
    this.meta = { updatedAt: 0, sources: [], loaded: false };
    this.updating = null;
    this.load();
  }

  fileFor(id) { return path.join(this.dir, `${id}.txt`); }

  load() {
    fs.mkdirSync(this.dir, { recursive: true });
    this.engine.reset();
    let newest = 0;
    for (const src of FILTER_SOURCES) {
      const file = this.fileFor(src.id);
      try {
        if (!fs.existsSync(file)) continue;
        const stat = fs.statSync(file);
        const text = fs.readFileSync(file, 'utf8');
        this.engine.addList(text, src.id);
        if (stat.mtimeMs > newest) newest = stat.mtimeMs;
      } catch (err) { log().warn('Filter list load failed', src.id, err.message); }
    }
    this.meta = { updatedAt: newest, sources: this.engine.sources, loaded: this.engine.networkCount > 0 };
    return this.meta;
  }

  stats() {
    return { ...this.engine.stats(), updatedAt: this.meta.updatedAt, loaded: this.engine.networkCount > 0 };
  }

  async update(force = false) {
    if (this.updating) return this.updating;
    this.updating = (async () => {
      const errors = [];
      let updated = 0;
      for (const src of FILTER_SOURCES) {
        const file = this.fileFor(src.id);
        let fresh = false;
        try {
          if (fs.existsSync(file)) {
            const age = Date.now() - fs.statSync(file).mtimeMs;
            if (!force && age < UPDATE_INTERVAL_MS) fresh = true;
          }
          if (!fresh) {
            const text = await fetchText(src.url);
            writeAtomic(file, text);
            updated++;
          }
        } catch (err) {
          errors.push(`${src.title}: ${err.message}`);
          log().warn('Filter list update failed', src.id, err.message);
        }
      }
      this.load();
      return { ok: errors.length === 0 || this.meta.loaded, partial: errors.length > 0 && this.meta.loaded, updated, errors, stats: this.stats() };
    })();
    try { return await this.updating; } finally { this.updating = null; }
  }
}

class HostBlocklist {
  constructor(file) {
    this.file = file;
    this.domains = new Set();
    this.updatedAt = 0;
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.file)) return;
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.domains = new Set(Array.isArray(data.domains) ? data.domains : []);
      this.updatedAt = data.updatedAt || 0;
    } catch (_) { this.domains = new Set(); this.updatedAt = 0; }
  }

  parseHostfile(text) {
    const domains = new Set();
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const parts = line.split(/\s+/);
      if (parts.length >= 2 && /^(0\.0\.0\.0|127\.0\.0\.1)$/.test(parts[0])) {
        const d = parts[1].toLowerCase().replace(/\.$/, '');
        if (/^[a-z0-9.-]+$/.test(d) && d.includes('.')) domains.add(d);
      } else if (parts.length === 1 && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(parts[0])) {
        domains.add(parts[0].toLowerCase());
      }
    }
    return domains;
  }

  async update() {
    // Since 21 October 2026 abuse.ch serves URLhaus file exports only with a personal Auth-Key.
    // PELIX ships no credentials, so the online list is not requested: existing locally stored
    // domains (if any) stay active, and there is no failing background fetch or hidden traffic.
    // See docs/LIMITATIONS.md and docs/NETWORK.md.
    return { ok: true, updated: false, skipped: 'auth_key_required', count: this.domains.size, updatedAt: this.updatedAt };
  }

  /** Exact hostname or any parent domain listed in URLhaus. */
  isListed(hostname) {
    if (!hostname || this.domains.size === 0) return false;
    const host = hostname.toLowerCase().replace(/\.$/, '');
    const parts = host.split('.');
    for (let i = 0; i < parts.length - 1; i++) {
      if (this.domains.has(parts.slice(i).join('.'))) return true;
    }
    return false;
  }
}

module.exports = { FILTER_SOURCES, URLHAUS_URL, UPDATE_INTERVAL_MS, FilterListManager, HostBlocklist, fetchText };
