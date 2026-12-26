'use strict';

const SEARCH_ENGINES = {
  google: { id: 'google', name: 'Google', template: 'https://www.google.com/search?q=%s', prefix: '!g', home: 'https://www.google.com/' },
  yandex: { id: 'yandex', name: 'Яндекс', template: 'https://yandex.ru/search/?text=%s', prefix: '!y', home: 'https://yandex.ru/' },
  bing: { id: 'bing', name: 'Bing', template: 'https://www.bing.com/search?q=%s', prefix: '!b', home: 'https://www.bing.com/' },
  duckduckgo: { id: 'duckduckgo', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s', prefix: '!d', home: 'https://duckduckgo.com/' },
  custom: { id: 'custom', name: 'Своя ПС', template: '', prefix: '!c', home: '' }
};

function listEngines(search = {}) {
  return Object.values(SEARCH_ENGINES)
    .filter((e) => e.id !== 'custom' || (search.customUrl && search.customUrl.includes('%s')))
    .map((e) => (e.id === 'custom' ? { ...e, name: search.customName || 'Своя ПС', template: search.customUrl } : e));
}

function getEngine(id, search = {}) {
  if (id === 'custom' && search.customUrl && search.customUrl.includes('%s')) {
    return { ...SEARCH_ENGINES.custom, name: search.customName || 'Своя ПС', template: search.customUrl };
  }
  return SEARCH_ENGINES[id] || SEARCH_ENGINES.google;
}

function buildSearchUrl(query, engineId, search = {}) {
  const engine = getEngine(engineId, search);
  return engine.template.replace('%s', encodeURIComponent(query));
}

/** Returns {kind:'url'|'search', url, query, engine, engineId, explicitEngine}. Does NOT change engine by locale. */
function parseAddressInput(rawInput, search = {}) {
  const input = String(rawInput || '').trim();
  const defaultEngineId = search.engine || 'google';
  if (!input) return { kind: 'empty', url: '' };

  // Quick engine prefixes: !g, !y, !b, !d, !c (must be followed by whitespace).
  const prefixMatch = /^!(g|y|b|d|c)\s+([\s\S]+)$/i.exec(input);
  if (prefixMatch) {
    const map = { g: 'google', y: 'yandex', b: 'bing', d: 'duckduckgo', c: 'custom' };
    let engineId = map[prefixMatch[1].toLowerCase()];
    if (engineId === 'custom' && !(search.customUrl && search.customUrl.includes('%s'))) engineId = defaultEngineId;
    const query = prefixMatch[2].trim();
    return { kind: 'search', url: buildSearchUrl(query, engineId, search), query, engineId, explicitEngine: true };
  }

  if (/\s/.test(input)) {
    return { kind: 'search', url: buildSearchUrl(input, defaultEngineId, search), query: input, engineId: defaultEngineId, explicitEngine: false };
  }

  if (/^https?:\/\//i.test(input)) {
    try { return { kind: 'url', url: new URL(input).toString() }; } catch (_) { /* treat as search */ }
  }

  if (/^pelix:\/\/[a-z-]+(?:[/?#]|$)/i.test(input)) {
    const withSlash = input.replace(/^(pelix:\/\/[a-z-]+)$/i, '$1/');
    return { kind: 'url', url: withSlash, internal: true };
  }

  // Never execute dangerous schemes from the address bar.
  if (/^[a-z][a-z0-9+.-]*:/i.test(input) && !/^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(input) && !/^localhost(?::\d+)?(?:[/?#]|$)/i.test(input)) {
    const scheme = input.slice(0, input.indexOf(':')).toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return { kind: 'search', url: buildSearchUrl(input, defaultEngineId, search), query: input, engineId: defaultEngineId, explicitEngine: false };
    }
  }

  const hostLike = /^(localhost|\[[0-9a-f:]+\]|(\d{1,3}\.){3}\d{1,3}|([\p{L}\p{N}-]+\.)+[\p{L}]{2,})(:\d{1,5})?(?:[/?#][^\s]*)?$/iu.test(input);
  if (hostLike) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(input);
    try {
      const u = new URL(`${local ? 'http' : 'https'}://${input}`);
      if (u.hostname && (u.hostname.includes('.') || u.hostname === 'localhost' || u.hostname.startsWith('['))) {
        return { kind: 'url', url: u.toString() };
      }
    } catch (_) { /* fall through to search */ }
  }

  return { kind: 'search', url: buildSearchUrl(input, defaultEngineId, search), query: input, engineId: defaultEngineId, explicitEngine: false };
}

function isWebUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch (_) { return false; }
}

function isInternalUrl(url) {
  return typeof url === 'string' && url.startsWith('pelix://');
}

function getHostname(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; }
}

/** Last-two-labels approximation of a registrable domain (no PSL dependency). Used for cookies/adblock only. */
function siteKey(hostname) {
  if (!hostname) return '';
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (h.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return h;
  const parts = h.split('.');
  return parts.length <= 2 ? h : parts.slice(-2).join('.');
}

function displayUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'pelix:') return `pelix://${u.hostname}${u.pathname}`;
    const path = (u.pathname === '/' ? '' : u.pathname) + u.search + u.hash;
    return `${u.hostname}${path}`;
  } catch (_) { return String(url || ''); }
}

function normalizeUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch (_) { return null; }
}

/** Suggest history/bookmark/search items for the omnibox. */
function buildSuggestions(input, { history = [], bookmarks = [], search = {}, limit = 8 }) {
  const q = String(input || '').trim();
  const ql = q.toLowerCase();
  const parsed = parseAddressInput(q, search);
  const out = [];
  if (!q) {
    for (const b of bookmarks.slice(0, limit)) out.push({ type: 'bookmark', title: b.title || displayUrl(b.url), url: b.url, subtitle: displayUrl(b.url), score: 1 });
    return out;
  }
  const seen = new Set();
  const add = (item) => {
    if (out.length >= limit || seen.has(item.url)) return;
    seen.add(item.url);
    out.push(item);
  };
  if (parsed.kind === 'url') {
    add({ type: 'url', title: displayUrl(parsed.url), url: parsed.url, subtitle: q, primary: true });
  } else if (parsed.kind === 'search') {
    add({ type: 'search', title: `${q}`, subtitle: parsed.url, url: parsed.url, engineId: parsed.engineId, query: parsed.query, primary: true });
  }
  const matchList = (list, type) => {
    const scored = [];
    for (const item of list) {
      const title = String(item.title || '').toLowerCase();
      const url = String(item.url || '').toLowerCase();
      let score = 0;
      if (title === ql) score = 100;
      else if (title.startsWith(ql)) score = 80;
      else if (url.includes(ql)) score = 60;
      else if (title.includes(ql)) score = 45;
      else if (ql.length > 2) {
        // token prefix match ("git hub" → "GitHub")
        const tokens = ql.split(/\s+/).filter(Boolean);
        if (tokens.length > 1 && tokens.every((t) => title.includes(t) || url.includes(t))) score = 35;
      }
      if (score > 0) scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score);
    for (const { item, score } of scored) {
      add({ type, title: item.title || displayUrl(item.url), url: item.url, subtitle: displayUrl(item.url), score, favicon: item.favicon || '' });
    }
  };
  matchList(bookmarks, 'bookmark');
  matchList(history.slice(0, 400), 'history');
  return out.slice(0, limit);
}

module.exports = {
  SEARCH_ENGINES, listEngines, getEngine, buildSearchUrl, parseAddressInput, isWebUrl, isInternalUrl,
  getHostname, siteKey, displayUrl, normalizeUrl, buildSuggestions
};
