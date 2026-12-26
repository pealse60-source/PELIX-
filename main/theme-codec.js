'use strict';
// Theme bundles & appearance patches: the single gatekeeper between renderer UI (Easy Setup overlay,
// Settings → Appearance) and settings.json. Pure functions, no Electron imports, unit-tested.

const FORMAT = 'pelix-theme';
const VERSION = 1;
const MAX_THEMES = 30;
const MAX_NAME = 40;
const MAX_IMPORT_BYTES = 256 * 1024;

const ENUMS = {
  mode: ['dark', 'light'],
  tabStyle: ['rounded', 'square', 'pill'],
  density: ['comfortable', 'compact'],
  animations: ['full', 'reduced', 'off']
};
const COLORS = ['accent', 'accent2', 'glow', 'bg', 'surface', 'surface2', 'text', 'muted'];
const RANGES = {
  glowStrength: [0, 1],
  opacity: [0.6, 1],
  radius: [0, 24],
  uiScale: [0.85, 1.3]
};
const BOOLS = ['blur'];
const THEME_KEYS = [...COLORS, ...Object.keys(ENUMS), ...Object.keys(RANGES), ...BOOLS];
const WALLPAPERS = {
  builtin: ['crimson-abyss', 'carbon-pulse', 'ember-horizon', 'graphite-grid'],
  live: ['eclipse', 'mist', 'grid', 'ash']
};
const PATCH_BOOL_PATHS = ['layout.bookmarksBar', 'layout.musicBar', 'layout.sidebar.visible', 'startPage.effects.glow'];
const PATCH_ENUMS = { 'layout.tabPosition': ['top', 'left'] };

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function normHex(v) {
  if (typeof v !== 'string') return '';
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim());
  if (!m) return '';
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return `#${h}`;
}

function cleanName(v) {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
}

function clampNum(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(Math.min(max, Math.max(min, n)) * 1000) / 1000;
}

/** Keep only valid theme fields, normalized (lowercase hex, clamped numbers, known enums). */
function sanitizeTheme(input) {
  const out = {};
  if (!isPlainObject(input)) return out;
  for (const key of THEME_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
    const v = input[key];
    if (COLORS.includes(key)) {
      const hex = normHex(v);
      if (hex) out[key] = hex;
    } else if (ENUMS[key]) {
      if (ENUMS[key].includes(v)) out[key] = v;
    } else if (RANGES[key]) {
      const n = clampNum(v, RANGES[key][0], RANGES[key][1]);
      if (n !== null) out[key] = n;
    } else if (BOOLS.includes(key)) {
      if (typeof v === 'boolean') out[key] = v;
    }
  }
  return out;
}

/** Portable wallpaper choice for theme bundles: built-in image, live scene or none. Custom media stay local. */
function sanitizeWallpaper(input) {
  if (!isPlainObject(input)) return null;
  const type = input.type;
  if (type === 'none') return { type: 'none' };
  if ((type === 'builtin' || type === 'live') && WALLPAPERS[type].includes(input.value)) return { type, value: input.value };
  return null;
}

/** Build an exportable bundle from live settings. */
function buildThemeBundle(settings, name, now) {
  const s = isPlainObject(settings) ? settings : {};
  return {
    format: FORMAT,
    version: VERSION,
    name: cleanName(name),
    savedAt: Number(now) || Date.now(),
    theme: sanitizeTheme(s.theme),
    wallpaper: sanitizeWallpaper(s.startPage && s.startPage.wallpaper)
  };
}

/** Parse raw JSON text or an object into a validated bundle. */
function parseThemeBundle(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    if (raw.length > MAX_IMPORT_BYTES) return { ok: false, error: 'too_large' };
    try { data = JSON.parse(raw); } catch (_) { return { ok: false, error: 'invalid_json' }; }
  }
  if (!isPlainObject(data)) return { ok: false, error: 'invalid_format' };
  if (data.format !== FORMAT) return { ok: false, error: 'invalid_format' };
  if (data.version !== VERSION) return { ok: false, error: 'unsupported_version' };
  const theme = sanitizeTheme(data.theme);
  if (Object.keys(theme).length === 0) return { ok: false, error: 'empty_theme' };
  return {
    ok: true,
    bundle: {
      format: FORMAT,
      version: VERSION,
      name: cleanName(data.name),
      savedAt: clampNum(data.savedAt, 0, 9e15) || 0,
      theme,
      wallpaper: sanitizeWallpaper(data.wallpaper)
    }
  };
}

/** Flat settings patch (dotted paths) for a validated bundle. */
function bundlePatch(bundle) {
  if (!isPlainObject(bundle)) return {};
  const out = {};
  const theme = sanitizeTheme(bundle.theme);
  for (const [k, v] of Object.entries(theme)) out[`theme.${k}`] = v;
  const wp = sanitizeWallpaper(bundle.wallpaper);
  if (wp) {
    out['startPage.wallpaper.type'] = wp.type;
    if (wp.value) out['startPage.wallpaper.value'] = wp.value;
  }
  return out;
}

function sanitizeCursorId(v) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!s || s.length > 120 || /[\\/]|\.\.|[\u0000-\u001f]/.test(s)) return '';
  return s;
}

/**
 * Validate an arbitrary dotted patch from the Easy Setup overlay. Only appearance keys are allowed;
 * theme fields go through sanitizeTheme, the rest through explicit whitelists.
 */
function sanitizePatch(patch) {
  const out = {};
  if (!isPlainObject(patch)) return out;
  const themeIn = {};
  for (const [k, v] of Object.entries(patch)) {
    if (k.startsWith('theme.')) {
      const field = k.slice(6);
      if (!field.includes('.')) themeIn[field] = v;
      continue;
    }
    if (PATCH_BOOL_PATHS.includes(k)) {
      if (typeof v === 'boolean') out[k] = v;
      continue;
    }
    if (PATCH_ENUMS[k]) {
      if (PATCH_ENUMS[k].includes(v)) out[k] = v;
      continue;
    }
    if (k === 'personalization.cursor') {
      const id = sanitizeCursorId(v);
      if (id) out[k] = id;
    }
  }
  for (const [k, v] of Object.entries(sanitizeTheme(themeIn))) out[`theme.${k}`] = v;
  // Wallpaper needs both halves in one patch (type + value); a lone value is ignored.
  if (Object.prototype.hasOwnProperty.call(patch, 'startPage.wallpaper.type')) {
    const wp = sanitizeWallpaper({ type: patch['startPage.wallpaper.type'], value: patch['startPage.wallpaper.value'] });
    if (wp) {
      out['startPage.wallpaper.type'] = wp.type;
      if (wp.value) out['startPage.wallpaper.value'] = wp.value;
    }
  }
  return out;
}

/** Validate the saved-themes list stored in settings.personalization.customThemes. */
function sanitizeSavedTheme(entry) {
  if (!isPlainObject(entry)) return null;
  const id = typeof entry.id === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(entry.id) ? entry.id : '';
  const name = cleanName(entry.name);
  const theme = sanitizeTheme(entry.theme);
  if (!id || !name || Object.keys(theme).length === 0) return null;
  const createdAt = clampNum(entry.createdAt, 0, 9e15) || 0;
  return { id, name, theme, wallpaper: sanitizeWallpaper(entry.wallpaper), createdAt };
}

function sanitizeSavedThemes(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const ids = new Set();
  for (const raw of list) {
    const t = sanitizeSavedTheme(raw);
    if (!t || ids.has(t.id)) continue;
    ids.add(t.id);
    out.push(t);
    if (out.length >= MAX_THEMES) break;
  }
  return out;
}

function uniqueThemeName(list, wanted, max) {
  const names = new Set((list || []).map((x) => String((x && x.name) || '').toLowerCase()));
  const base = cleanName(wanted) || 'Theme';
  if (!names.has(base.toLowerCase())) return base;
  for (let i = 2; i < 100; i++) {
    const suffix = ` (${i})`;
    const cand = `${base.slice(0, (max || MAX_NAME) - suffix.length)}${suffix}`;
    if (!names.has(cand.toLowerCase())) return cand;
  }
  return `${base.slice(0, 30)}-${Date.now().toString(36)}`;
}

/** Safe export file stem: keeps letters/digits, everything else collapses to "-". */
function slugify(name) {
  const s = String(name || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '');
  return `${s || 'pelix-theme'}.pelix-theme.json`;
}

/** Apply a validated flat patch to a JsonStore-like settings object, then persist once. */
function applyPatch(store, patch) {
  let n = 0;
  for (const [k, v] of Object.entries(patch || {})) {
    store.set(k, v);
    n++;
  }
  if (n) store.save();
  return n;
}

module.exports = {
  FORMAT, VERSION, MAX_THEMES, MAX_NAME, MAX_IMPORT_BYTES, THEME_KEYS, COLORS, ENUMS, RANGES, WALLPAPERS,
  cleanName, normHex, sanitizeTheme, sanitizeWallpaper, buildThemeBundle, parseThemeBundle, bundlePatch, sanitizePatch,
  sanitizeSavedTheme, sanitizeSavedThemes, uniqueThemeName, slugify, applyPatch
};
