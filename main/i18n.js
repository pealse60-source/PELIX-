'use strict';
const fs = require('fs');
const path = require('path');

const cache = new Map();
let localeDir = path.join(__dirname, '..', 'locales');

function setLocaleDir(dir) { localeDir = dir; cache.clear(); }

function availableLocales() {
  try {
    return fs.readdirSync(localeDir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));
  } catch (_) { return ['ru']; }
}

function loadLocale(lang) {
  const code = availableLocales().includes(lang) ? lang : 'ru';
  if (cache.has(code)) return cache.get(code);
  let dict = {};
  try { dict = JSON.parse(fs.readFileSync(path.join(localeDir, `${code}.json`), 'utf8')); } catch (_) { dict = {}; }
  cache.set(code, dict);
  return dict;
}

function lookup(dict, key) {
  const parts = String(key).split('.');
  let cur = dict;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[p];
  }
  return cur;
}

/**
 * Translate a key. Supports flat keys ("nav.back") and objects/arrays via dotted path.
 * Placeholders: {name}. Missing keys return the key itself (visible in QA, never blank).
 */
function t(lang, key, vars) {
  const dict = loadLocale(lang);
  let value = lookup(dict, key);
  if (value === undefined) {
    const fallback = loadLocale('ru');
    value = lookup(fallback, key);
  }
  if (value === undefined) return String(key);
  // Section entries such as perf.max are objects ({ name, desc }); a bare lookup of perf.max means the short label.
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.name === 'string') value = value.name;
  if (typeof value === 'string' && vars) {
    return value.replace(/\{(\w+)\}/g, (m, name) => (vars[name] !== undefined ? String(vars[name]) : m));
  }
  return value;
}

module.exports = { t, loadLocale, availableLocales, setLocaleDir };
