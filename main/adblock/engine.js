'use strict';
// PELIX filter engine: EasyList-compatible network filters + element hiding.
// No external dependencies. Rules that use unsupported options are skipped (fail-open, never break pages).

const TYPE_OPTIONS = new Set([
  'script', 'image', 'stylesheet', 'object', 'xmlhttprequest', 'xhr', 'subdocument', 'frame', 'document', 'doc',
  'font', 'media', 'websocket', 'ping', 'beacon', 'other', 'all'
]);
const TYPE_MAP = {
  xmlhttprequest: 'xhr', xhr: 'xhr', subdocument: 'subdocument', frame: 'subdocument', document: 'document', doc: 'document',
  script: 'script', image: 'image', stylesheet: 'stylesheet', object: 'object', font: 'font', media: 'media',
  websocket: 'websocket', ping: 'ping', beacon: 'ping', other: 'other', all: 'all'
};
const STOP_TOKENS = new Set([
  'com', 'net', 'org', 'info', 'biz', 'www', 'http', 'https', 'html', 'htm', 'php', 'asp', 'aspx', 'jsp',
  'css', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'woff', 'woff2', 'ttf', 'json', 'xml', 'index',
  'static', 'assets', 'asset', 'images', 'image', 'img', 'cdn', 'min', 'js', 'ru', 'en', 'the', 'and', 'for', 'with'
]);
const UNSUPPORTED_OPTIONS = new Set([
  'popup', 'csp', 'redirect', 'redirect-rule', 'removeparam', 'rewrite', 'replace', 'empty', 'mp4', 'inline-script',
  'inline-font', 'genericblock', 'generichide', 'elemhide', 'specifichide', 'badfilter', 'webrtc', 'strict1p', 'strict3p',
  'denyallow', 'method', 'to', 'header', 'permissions', 'urlskip', 'uritransform', 'ipaddress', 'reason'
]);
const BENIGN_OPTIONS = new Set(['collapse', '~collapse', 'donottrack', 'important']);
const MAX_GENERIC_COSMETIC = 4500;
const MAX_SELECTOR_LENGTH = 400;

const SEP_RE = '^(?:[^a-zA-Z0-9_.%\\-]|$)';

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function domainMatches(host, domain) {
  if (!host || !domain) return false;
  return host === domain || host.endsWith(`.${domain}`);
}

function matchesDomainSet(set, host) {
  for (const d of set) if (domainMatches(host, d)) return true;
  return false;
}

function extractToken(pattern) {
  const candidates = pattern.match(/[a-zA-Z0-9%]{3,}/g);
  if (!candidates) return null;
  let best = null;
  for (const c of candidates) {
    const low = c.toLowerCase();
    if (STOP_TOKENS.has(low)) continue;
    if (!best || c.length > best.length) best = c;
  }
  return best ? best.toLowerCase() : null;
}

function compileRegex(pattern, matchCase) {
  let s = pattern;
  let domainAnchor = false;
  let startAnchor = false;
  let endAnchor = false;
  if (s.startsWith('||')) { domainAnchor = true; s = s.slice(2); }
  else if (s.startsWith('|')) { startAnchor = true; s = s.slice(1); }
  if (s.endsWith('|')) { endAnchor = true; s = s.slice(0, -1); }
  let body = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '*') body += '.*';
    else if (c === '^') body += SEP_RE;
    else if (c === '\\' && i + 1 < s.length) { body += escapeRegex(s[++i]); }
    else body += escapeRegex(c);
  }
  let re = body;
  if (domainAnchor) re = '^[a-z][a-z0-9+.-]*:\\/\\/(?:[^\\/?#]*\\.)?' + body;
  else if (startAnchor) re = '^' + body;
  if (endAnchor) re += '$';
  return new RegExp(re, matchCase ? '' : 'i');
}

function parseNetworkRule(line) {
  let raw = line.trim();
  if (!raw || raw.startsWith('!') || raw.startsWith('[') || raw.startsWith('#')) return null;
  // Lines that are purely comments/hosts entries aren't network filters.
  if (raw.includes('##') || raw.includes('#@#') || raw.includes('#?#') || raw.includes('#$#') || raw.includes('#%#')) return null;

  let exception = false;
  if (raw.startsWith('@@')) { exception = true; raw = raw.slice(2); }

  let pattern = raw;
  let optionsStr = '';
  let isRegexPattern = false;
  if (pattern.startsWith('/')) {
    const lastSlash = pattern.lastIndexOf('/');
    const dollar = pattern.indexOf('$', lastSlash);
    if (lastSlash > 0) {
      isRegexPattern = true;
      if (dollar > 0) { optionsStr = pattern.slice(dollar + 1); pattern = pattern.slice(0, dollar); }
    }
  } else {
    const dollar = pattern.lastIndexOf('$');
    if (dollar > 0) { optionsStr = pattern.slice(dollar + 1); pattern = pattern.slice(0, dollar); }
  }
  if (!pattern || pattern === '|' || pattern === '||') return null;
  if (!isRegexPattern) {
    // Strip anchors before token extraction.
    let p = pattern;
    if (p.startsWith('||')) p = p.slice(2); else if (p.startsWith('|')) p = p.slice(1);
    if (p.endsWith('|')) p = p.slice(0, -1);
    // Plain domain-only patterns with TLD-only token become unindexed and are handled below.
    if (!p) return null;
  }

  let matchCase = false;
  let important = false;
  let thirdParty = null;
  let types = null;
  let notTypes = null;
  const include = new Set();
  const exclude = new Set();

  if (optionsStr) {
    for (const rawOpt of optionsStr.split(',')) {
      const opt = rawOpt.trim();
      if (!opt) continue;
      const neg = opt.startsWith('~');
      const name = (neg ? opt.slice(1) : opt).toLowerCase();
      if (name === 'third-party' || name === '3p') { thirdParty = !neg; continue; }
      if (name === 'match-case') { matchCase = true; continue; }
      if (name === 'important') { important = true; continue; }
      if (name === 'domain' || name === 'from') {
        const value = opt.slice(opt.indexOf('=') + 1);
        for (const d of value.split('|')) {
          const dd = d.trim().toLowerCase();
          if (!dd) continue;
          if (dd.startsWith('~')) exclude.add(dd.slice(1)); else include.add(dd);
        }
        continue;
      }
      if (TYPE_OPTIONS.has(name)) {
        const mapped = TYPE_MAP[name];
        if (neg) { (notTypes || (notTypes = new Set())).add(mapped); }
        else { (types || (types = new Set())).add(mapped); }
        continue;
      }
      if (BENIGN_OPTIONS.has(name) || BENIGN_OPTIONS.has(opt)) continue;
      if (UNSUPPORTED_OPTIONS.has(name)) return null;
      // Unknown option: skip the rule. Fail-open keeps normal sites working.
      return null;
    }
  }

  let regex;
  try {
    if (isRegexPattern) {
      regex = new RegExp(pattern.slice(1, -1), matchCase ? '' : 'i');
    } else {
      regex = compileRegex(pattern, matchCase);
    }
  } catch (_) { return null; }

  let token = null;
  if (!isRegexPattern) {
    let p = pattern;
    if (p.startsWith('||')) p = p.slice(2); else if (p.startsWith('|')) p = p.slice(1);
    if (p.endsWith('|')) p = p.slice(0, -1);
    token = extractToken(p);
  }
  // Rules with fewer than 2 literal characters in the pattern are too broad/noisy.
  if (!isRegexPattern) {
    let p = pattern.replace(/^(\|\|?)/, '').replace(/\|$/, '');
    const literal = (p.match(/[a-zA-Z0-9]/g) || []).length;
    if (literal < 3) return null;
  }

  return { raw: line.trim(), exception, regex, token, thirdParty, types, notTypes, include, exclude, important };
}

function typeAllowed(rule, type) {
  if (rule.notTypes && (rule.notTypes.has(type) || rule.notTypes.has('all'))) return false;
  if (type === 'document') {
    // Generic network filters must never block top-level navigation; only explicit $document rules may.
    return !!(rule.types && (rule.types.has('document') || rule.types.has('all')));
  }
  if (!rule.types) return true;
  return rule.types.has(type) || rule.types.has('all');
}

class FilterEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.networkIndex = new Map(); // token → rules[]
    this.networkUnindexed = [];
    this.networkCount = 0;
    this.exceptionCount = 0;
    this.cosmetic = {
      generic: [],
      genericSet: new Set(),
      domain: new Map(), // domain → selectors[]
      domainExceptions: new Map(), // domain → Set(selector)
      genericExceptions: new Set()
    };
    this.sources = [];
  }

  addNetworkRule(line) {
    const rule = parseNetworkRule(line);
    if (!rule) return false;
    this.networkCount++;
    if (rule.exception) this.exceptionCount++;
    if (rule.token) {
      let bucket = this.networkIndex.get(rule.token);
      if (!bucket) { bucket = []; this.networkIndex.set(rule.token, bucket); }
      bucket.push(rule);
    } else {
      // Domain-anchored rules without a useful token are indexed by their hostname when possible.
      const m = /^\|\|([a-z0-9.-]+)/i.exec(rule.raw.replace(/^@@/, ''));
      if (m && m[1].length >= 3) {
        const key = m[1].toLowerCase();
        let bucket = this.networkIndex.get(key);
        if (!bucket) { bucket = []; this.networkIndex.set(key, bucket); }
        bucket.push(rule);
      } else {
        this.networkUnindexed.push(rule);
      }
    }
    return true;
  }

  addCosmeticRule(line) {
    const exIdx = line.indexOf('#@#');
    const hideIdx = line.indexOf('##');
    if (exIdx < 0 && hideIdx < 0) return false;
    // Skip extended syntax (#?#, #$#, #%#) and AdGuard-specific cosmetic rules.
    if ((exIdx < 0 && line.includes('#?#')) || line.includes('#$#') || line.includes('#%#') || line.includes('#@?#') || line.includes('#@$#')) return false;
    const isException = exIdx >= 0 && (hideIdx < 0 || exIdx < hideIdx);
    const idx = isException ? exIdx : hideIdx;
    const domainsRaw = line.slice(0, idx).trim();
    const selector = line.slice(idx + (isException ? 3 : 2)).trim();
    if (!selector || selector.length > MAX_SELECTOR_LENGTH) return false;
    if (/[+:]js\(|:has-text\(|:upward\(|:xpath\(|:style\(|:remove\(|:matches-css|:min-text-length|:watch-attr|:others\(|:if\(|:if-not\(|:matches-attr\(|:matches-path\(|\^/.test(selector)) return false;
    if (selector.startsWith('^')) return false;
    // Reject selectors with control characters.
    if (/[\u0000-\u001f]/.test(selector)) return false;
    const domains = [];
    for (const raw of domainsRaw.split(',')) {
      const d = raw.trim().toLowerCase();
      if (!d) continue;
      if (d.startsWith('~')) continue; // negated-only cosmetic rules are handled as generic in lists; skip to stay safe
      domains.push(d);
    }
    const c = this.cosmetic;
    if (domains.length === 0) {
      if (isException) c.genericExceptions.add(selector);
      else if (!c.genericSet.has(selector)) {
        if (c.generic.length < MAX_GENERIC_COSMETIC * 2) { c.generic.push(selector); c.genericSet.add(selector); }
      }
    } else {
      for (const d of domains) {
        if (isException) {
          let set = c.domainExceptions.get(d);
          if (!set) { set = new Set(); c.domainExceptions.set(d, set); }
          set.add(selector);
        } else {
          let arr = c.domain.get(d);
          if (!arr) { arr = []; c.domain.set(d, arr); }
          arr.push(selector);
        }
      }
    }
    return true;
  }

  addList(text, source) {
    let network = 0, cosmetic = 0;
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('!') || line.startsWith('[')) continue;
      if (line.includes('##') || line.includes('#@#')) {
        if (this.addCosmeticRule(line)) cosmetic++;
      } else {
        if (this.addNetworkRule(line)) network++;
      }
    }
    this.sources.push({ source, network, cosmetic });
    return { network, cosmetic };
  }

  /**
   * Match a request. req: {url, sourceUrl, type, thirdParty}
   * Returns {blocked, exception, rule}.
   */
  match(req) {
    const url = req.url || '';
    const type = req.type || 'other';
    const thirdParty = !!req.thirdParty;
    let sourceHost = '';
    try { sourceHost = new URL(req.sourceUrl || url).hostname.toLowerCase(); } catch (_) { sourceHost = ''; }

    const tokens = new Set();
    const matches = url.toLowerCase().match(/[a-z0-9%]{3,}/g);
    if (matches) for (const t of matches) tokens.add(t);

    let exceptionRule = null;
    let normalBlock = null;
    let importantBlock = null;

    const testRule = (rule) => {
      if (!typeAllowed(rule, type)) return false;
      if (rule.thirdParty !== null && rule.thirdParty !== thirdParty) return false;
      if (rule.include.size > 0 && !matchesDomainSet(rule.include, sourceHost)) return false;
      if (rule.exclude.size > 0 && matchesDomainSet(rule.exclude, sourceHost)) return false;
      return rule.regex.test(url);
    };

    for (const token of tokens) {
      const bucket = this.networkIndex.get(token);
      if (!bucket) continue;
      for (const rule of bucket) {
        if (!testRule(rule)) continue;
        if (rule.exception) { if (!exceptionRule) exceptionRule = rule; }
        else if (rule.important) { importantBlock = rule; break; }
        else if (!normalBlock) normalBlock = rule;
      }
      if (importantBlock) break;
    }
    if (!importantBlock) {
      for (const rule of this.networkUnindexed) {
        if (!testRule(rule)) continue;
        if (rule.exception) { if (!exceptionRule) exceptionRule = rule; }
        else if (rule.important) { importantBlock = rule; break; }
        else if (!normalBlock) normalBlock = rule;
      }
    }
    if (importantBlock) return { blocked: true, exception: false, rule: importantBlock };
    if (exceptionRule) return { blocked: false, exception: true, rule: exceptionRule };
    if (normalBlock) return { blocked: true, exception: false, rule: normalBlock };
    return { blocked: false, exception: false, rule: null };
  }

  /** Build CSS for elemhide rules applicable to hostname. */
  getCosmeticCss(hostname) {
    const c = this.cosmetic;
    const host = String(hostname || '').toLowerCase();
    const chosen = [];
    const seen = new Set();
    const domainExceptions = new Set();
    const parts = host.split('.');
    const suffixes = [];
    for (let i = 0; i < parts.length - 1; i++) suffixes.push(parts.slice(i).join('.'));

    for (const suffix of suffixes) {
      const ex = c.domainExceptions.get(suffix);
      if (ex) for (const s of ex) domainExceptions.add(s);
    }
    if (host) {
      for (const suffix of suffixes) {
        const arr = c.domain.get(suffix);
        if (!arr) continue;
        for (const sel of arr) {
          if (seen.has(sel) || domainExceptions.has(sel)) continue;
          seen.add(sel); chosen.push(sel);
        }
      }
    }
    if (!host) return '';
    let genericAdded = 0;
    for (const sel of c.generic) {
      if (genericAdded >= MAX_GENERIC_COSMETIC) break;
      if (seen.has(sel) || c.genericExceptions.has(sel) || domainExceptions.has(sel)) continue;
      seen.add(sel); chosen.push(sel); genericAdded++;
    }
    if (!chosen.length) return '';
    let css = '';
    for (const sel of chosen) css += `${sel}{display:none!important}\n`;
    return css;
  }

  stats() {
    let domainSelectors = 0;
    for (const arr of this.cosmetic.domain.values()) domainSelectors += arr.length;
    return {
      networkRules: this.networkCount,
      exceptions: this.exceptionCount,
      indexedTokens: this.networkIndex.size,
      unindexedRules: this.networkUnindexed.length,
      genericCosmetic: this.cosmetic.generic.length,
      domainCosmeticRules: domainSelectors,
      cosmeticDomains: this.cosmetic.domain.size,
      sources: this.sources
    };
  }
}

module.exports = { FilterEngine, parseNetworkRule, domainMatches, MAX_GENERIC_COSMETIC };
