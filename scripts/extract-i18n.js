'use strict';
// Dev utility: collects i18n keys used in code and compares them with locales/ru.json & en.json.
// Usage: node scripts/extract-i18n.js [--verbose] [--list]
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SKIP = new Set(['node_modules', '.git', '.tools', 'dist', 'release', 'out', 'tests', 'locales', 'docs', 'installer']);
const keys = new Map(); // key -> [files]
const dynamic = new Map(); // template prefix -> file
const CALL = /(?:^|[^A-Za-z0-9_$])(?:t|PG\.t|PU\.t|ctx\.t|this\.t|_t)\(/g;
const KEY_RE = /^[A-Za-z0-9_.+-]+$/;

function add(key, file) {
  if (!key || key.length > 90 || !KEY_RE.test(key)) return;
  if (!keys.has(key)) keys.set(key, new Set());
  keys.get(key).add(file);
}

function scan(fileRel, c) {
  // 1) t('key'), t("key"), t(`key`), ctx.t('key'), PG.t('key'), PU.t('key'), this.t(...)
  let m;
  CALL.lastIndex = 0;
  while ((m = CALL.exec(c))) {
    const rest = c.slice(m.index + m[0].length);
    // direct literal
    let d = /^\s*(['"`])([^'"`$]+)\1/.exec(rest);
    if (d) {
      if (d[2].endsWith('.')) dynamic.set(d[2], fileRel);
      else add(d[2], fileRel);
      continue;
    }
    // template literal with interpolation: t(`prefix.${...}`)
    d = /^\s*`([A-Za-z0-9_.-]+)\$\{/.exec(rest);
    if (d) { dynamic.set(d[1], fileRel); continue; }
    // ternary: t(cond ? 'a' : 'b') or t(cond ? "a" : "b") with optional line breaks
    const tern = /^[^()]{0,160}?\?\s*(['"])([A-Za-z0-9_.+-]+)\1\s*:\s*(['"])([A-Za-z0-9_.+-]+)\3/.exec(rest);
    if (tern) { add(tern[2], fileRel); add(tern[4], fileRel); continue; }
    // ternary with single-quoted keys that contain apostrophes is not supported; keys are plain.
  }
  // 2) data-i18n* attributes in html: static keys and template keys
  const re2 = /data-i18n(?:-title|-placeholder|-aria)?="([^"$]*?)"/g;
  while ((m = re2.exec(c))) add(m[1], fileRel);
  const re2b = /data-i18n(?:-title|-placeholder|-aria)?="([A-Za-z0-9_.-]+\.[A-Za-z0-9_.-]*?)\$\{/g;
  while ((m = re2b.exec(c))) dynamic.set(m[1], fileRel);
}

function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) { if (!SKIP.has(f)) walk(p); continue; }
    if (!/\.(js|html)$/.test(f)) continue;
    if (p.endsWith('extract-i18n.js') || p.endsWith('i18n-dynamic.js')) continue;
    const rel = path.relative(ROOT, p).replace(/\\/g, '/');
    scan(rel, fs.readFileSync(p, 'utf8'));
  }
}
walk(ROOT);

function loadJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; } }
function flatten(obj, prefix, out) {
  out = out || {};
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

const ru = flatten(loadJson(path.join(ROOT, 'locales', 'ru.json')) || {}, '', {});
const en = flatten(loadJson(path.join(ROOT, 'locales', 'en.json')) || {}, '', {});
const dynSpec = require('./i18n-dynamic.js');
const prefixes = dynSpec.prefixes || [];
const required = dynSpec.required || [];
for (const k of required) add(k, '(i18n-dynamic)');

const isDynCovered = (k) => prefixes.some((p) => k.startsWith(p));
const missingRu = [...keys.keys()].filter((k) => !(k in ru)).sort();
const missingEn = [...keys.keys()].filter((k) => !(k in en)).sort();
const unusedRu = Object.keys(ru).filter((k) => !keys.has(k) && !isDynCovered(k)).sort();
const unusedEn = Object.keys(en).filter((k) => !(k in ru)).sort();
const missingRuVsEn = Object.keys(ru).filter((k) => !(k in en)).sort();
const dynPrefixNoKeys = prefixes.filter((p) => !Object.keys(ru).some((k) => k.startsWith(p)));
const ph = (s) => (String(s).match(/\{[A-Za-z0-9_]+\}/g) || []).sort().join(',');
const phMismatch = Object.keys(ru).filter((k) => (k in en) && ph(ru[k]) !== ph(en[k])).sort();

const report = {
  used: keys.size, ru: Object.keys(ru).length, en: Object.keys(en).length,
  missingRu: missingRu.length, missingEn: missingEn.length,
  unusedRu: unusedRu.length, enOnly: unusedEn.length, missingInEn: missingRuVsEn.length,
  placeholderMismatches: phMismatch.length, emptyDynPrefixes: dynPrefixNoKeys,
  dynamicPrefixes: [...new Set([...dynamic.keys(), ...prefixes])].sort()
};
console.log(JSON.stringify(report, null, 2));
if (process.argv.includes('--verbose')) {
  if (missingRu.length) console.log('\nMISSING RU:\n' + missingRu.join('\n'));
  if (missingEn.length) console.log('\nMISSING EN:\n' + missingEn.join('\n'));
  if (missingRuVsEn.length) console.log('\nMISSING IN EN:\n' + missingRuVsEn.join('\n'));
  if (unusedRu.length) console.log('\nUNUSED RU:\n' + unusedRu.join('\n'));
  if (phMismatch.length) console.log('\nPLACEHOLDER MISMATCH:\n' + phMismatch.join('\n'));
  if (dynPrefixNoKeys.length) console.log('\nEMPTY DYN PREFIXES:\n' + dynPrefixNoKeys.join('\n'));
}
if (process.argv.includes('--list')) console.log('\nUSED KEYS:\n' + [...keys.keys()].sort().join('\n'));
