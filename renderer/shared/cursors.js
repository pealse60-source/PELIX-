/* PELIX — cursor themes. Built-in pointers are inline SVG data URIs (no files, no network);
   "custom" resolves to a user-imported .cur/.ani/.png from <profile>/media/cursors/.
   Shared by every UI surface (chrome, side panel, overlay, internal pages) and unit tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PGCursors = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';
  const SVG = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
  const BUILTIN = [
    {
      id: 'gx', key: 'settings.cursors.gx', hot: [3, 2],
      svg: SVG(24, 24, '<path d="M3 2l0 17 4.5-4.3 3 6.9 3-1.3-3-6.9 6.3-.2z" fill="#0b0b0e" stroke="#ff2a3d" stroke-width="1.7" stroke-linejoin="round"/><path d="M6.2 6.2l0 7.6 2.2-2.1z" fill="#ff2a3d"/>')
    },
    {
      id: 'blade', key: 'settings.cursors.blade', hot: [2, 2],
      svg: SVG(24, 24, '<path d="M2 2l5.2 19 3.6-6.1 6.6-1.2z" fill="#ff2a3d" stroke="#0b0b0e" stroke-width="1.5" stroke-linejoin="round"/><path d="M7.2 21l1.3-5.4L13 14z" fill="#0b0b0e" opacity=".85"/>')
    },
    {
      id: 'dot', key: 'settings.cursors.dot', hot: [10, 10],
      svg: SVG(20, 20, '<circle cx="10" cy="10" r="7.2" fill="none" stroke="#0b0b0e" stroke-width="3.4" opacity=".85"/><circle cx="10" cy="10" r="7.2" fill="none" stroke="#ff2a3d" stroke-width="1.7"/><circle cx="10" cy="10" r="2.1" fill="#ffffff"/>')
    },
    {
      id: 'cross', key: 'settings.cursors.cross', hot: [11, 11],
      svg: SVG(22, 22, '<path d="M11 2v6M11 14v6M2 11h6M14 11h6" stroke="#0b0b0e" stroke-width="3.6" stroke-linecap="round" opacity=".8"/><path d="M11 2v6M11 14v6M2 11h6M14 11h6" stroke="#ff2a3d" stroke-width="1.6" stroke-linecap="round"/><circle cx="11" cy="11" r="1.4" fill="#ffffff"/>')
    }
  ];

  function dataUri(entry) {
    if (!entry || !entry.svg) return '';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(entry.svg)}`;
  }

  function cssValue(entry) {
    if (!entry || !entry.svg) return '';
    const hot = Array.isArray(entry.hot) ? entry.hot : [2, 2];
    return `url("${dataUri(entry)}") ${hot[0]} ${hot[1]}, default`;
  }

  /** Resolve the effective cursor from settings + the profile's cursor media list. */
  function resolve(settings, mediaCursors) {
    const p = (settings && settings.personalization) || {};
    const id = typeof p.cursor === 'string' && p.cursor ? p.cursor : 'system';
    if (id === 'system') return { id, kind: 'system', builtin: true, value: '' };
    const b = BUILTIN.find((x) => x.id === id);
    if (b) return { id, kind: 'builtin', builtin: true, key: b.key, value: cssValue(b) };
    const list = Array.isArray(mediaCursors) ? mediaCursors : [];
    const f = list.find((x) => x && (x.file === id || x.name === id));
    if (f && typeof f.url === 'string' && /^pelix-media:\/\//i.test(f.url)) {
      return { id: f.file, kind: 'custom', builtin: false, file: f.file, url: f.url, value: `url("${f.url.replace(/"/g, '%22')}") 4 4, default` };
    }
    return { id: 'system', kind: 'system', builtin: true, value: '' };
  }

  /** Apply the resolved cursor to a document (sets --pelix-cursor and the body.pelix-cur class). */
  function apply(settings, mediaCursors, doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.documentElement) return null;
    const r = resolve(settings, mediaCursors);
    if (r.value) d.documentElement.style.setProperty('--pelix-cursor', r.value);
    else d.documentElement.style.removeProperty('--pelix-cursor');
    if (d.body) d.body.classList.toggle('pelix-cur', !!r.value);
    return r;
  }

  return { BUILTIN, dataUri, cssValue, resolve, apply };
});
