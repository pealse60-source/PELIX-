/* PELIX — shared appearance presets (settings page, Easy Setup overlay and unit tests).
   A preset is a complete "look": palette + chrome shape (tabs, density, radius, glow) and, for the
   signature GX preset, a wallpaper. Everything here is plain data; main/theme-codec.js is the
   gatekeeper that validates the resulting patch before it reaches settings. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PGPresets = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';
  const BUILTIN_WALLPAPERS = ['crimson-abyss', 'carbon-pulse', 'ember-horizon', 'graphite-grid'];
  const LIVE_WALLPAPERS = ['eclipse', 'mist', 'grid', 'ash'];
  const ACCENTS = [
    { id: 'crimson', c: '#ff2a3d', c2: '#ff6372' },
    { id: 'ember', c: '#ff7a1a', c2: '#ffb15c' },
    { id: 'rose', c: '#f43f5e', c2: '#fda4af' },
    { id: 'violet', c: '#8b5cf6', c2: '#c084fc' },
    { id: 'blue', c: '#3b82f6', c2: '#60a5fa' },
    { id: 'emerald', c: '#10b981', c2: '#34d399' }
  ];
  const PRESETS = [
    { id: 'crimson', mode: 'dark', colors: { accent: '#ff2a3d', accent2: '#ff6372', glow: '#ff1f3d', bg: '#07070a', surface: '#111015', surface2: '#1a1820', text: '#f3eef0', muted: '#9f959b' },
      style: { tabStyle: 'rounded', density: 'comfortable', radius: 10, glowStrength: 0.55, opacity: 0.94, blur: true } },
    { id: 'gx', mode: 'dark', gx: true, colors: { accent: '#ff2a3d', accent2: '#ff5b6b', glow: '#ff1f3d', bg: '#050506', surface: '#0d0d10', surface2: '#16161b', text: '#f4f2f3', muted: '#8f8a8e' },
      style: { tabStyle: 'square', density: 'compact', radius: 2, glowStrength: 0.7, opacity: 0.98, blur: false },
      wallpaper: { type: 'builtin', value: 'carbon-pulse' } },
    { id: 'ember', mode: 'dark', colors: { accent: '#ff7a1a', accent2: '#ffb15c', glow: '#ff7a1a', bg: '#0c0705', surface: '#17100c', surface2: '#211712', text: '#fff3ea', muted: '#b39b8c' },
      style: { tabStyle: 'rounded', density: 'comfortable', radius: 10, glowStrength: 0.55, opacity: 0.94, blur: true } },
    { id: 'violet', mode: 'dark', colors: { accent: '#8b5cf6', accent2: '#c084fc', glow: '#8b5cf6', bg: '#0a0714', surface: '#130e22', surface2: '#1b1430', text: '#f3eeff', muted: '#a29ac0' },
      style: { tabStyle: 'rounded', density: 'comfortable', radius: 12, glowStrength: 0.6, opacity: 0.94, blur: true } },
    { id: 'midnight', mode: 'dark', colors: { accent: '#3b82f6', accent2: '#60a5fa', glow: '#3b82f6', bg: '#060812', surface: '#0d1222', surface2: '#141b32', text: '#eef2ff', muted: '#8f9bbd' },
      style: { tabStyle: 'rounded', density: 'comfortable', radius: 8, glowStrength: 0.5, opacity: 0.94, blur: true } },
    { id: 'emerald', mode: 'dark', colors: { accent: '#10b981', accent2: '#34d399', glow: '#10b981', bg: '#05100d', surface: '#0b1a16', surface2: '#112622', text: '#ecfdf5', muted: '#8fb3a7' },
      style: { tabStyle: 'rounded', density: 'comfortable', radius: 10, glowStrength: 0.5, opacity: 0.94, blur: true } },
    { id: 'light', mode: 'light', colors: { accent: '#e11d48', accent2: '#fb7185', glow: '#e11d48', bg: '#f4f5fa', surface: '#ffffff', surface2: '#e9ecf5', text: '#171922', muted: '#5d657a' },
      style: { tabStyle: 'rounded', density: 'comfortable', radius: 10, glowStrength: 0.3, opacity: 0.97, blur: true } }
  ];

  /** Flat settings patch (dotted paths) for a preset. */
  function presetPatch(p) {
    const out = { 'theme.mode': p.mode };
    for (const [k, v] of Object.entries(p.colors || {})) out[`theme.${k}`] = v;
    for (const [k, v] of Object.entries(p.style || {})) out[`theme.${k}`] = v;
    if (p.wallpaper) {
      out['startPage.wallpaper.type'] = p.wallpaper.type;
      out['startPage.wallpaper.value'] = p.wallpaper.value;
    }
    return out;
  }

  /** A preset is "active" when the palette (mode + accent + background) matches. */
  function matchPreset(theme, p) {
    const th = theme || {};
    const c = (p && p.colors) || {};
    return String(th.accent || '').toLowerCase() === String(c.accent || '').toLowerCase()
      && String(th.bg || '').toLowerCase() === String(c.bg || '').toLowerCase()
      && (th.mode || 'dark') === (p && p.mode);
  }

  function accentPatch(a) {
    return { 'theme.accent': a.c, 'theme.accent2': a.c2, 'theme.glow': a.c };
  }

  function wallpaperPatch(type, value) {
    if (type === 'none') return { 'startPage.wallpaper.type': 'none' };
    if (type === 'builtin' && BUILTIN_WALLPAPERS.includes(value)) return { 'startPage.wallpaper.type': 'builtin', 'startPage.wallpaper.value': value };
    if (type === 'live' && LIVE_WALLPAPERS.includes(value)) return { 'startPage.wallpaper.type': 'live', 'startPage.wallpaper.value': value };
    return null;
  }

  return { BUILTIN_WALLPAPERS, LIVE_WALLPAPERS, ACCENTS, PRESETS, presetPatch, matchPreset, accentPatch, wallpaperPatch };
});
