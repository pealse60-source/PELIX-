'use strict';
const { EventEmitter } = require('events');
const { getHostname, siteKey } = require('./url-utils');
const { domainMatches } = require('./adblock/engine');
const { log } = require('./logger');

const RESOURCE_TYPE_MAP = {
  mainFrame: 'document', subFrame: 'subdocument', stylesheet: 'stylesheet', script: 'script', image: 'image',
  font: 'font', object: 'object', xhr: 'xhr', ping: 'ping', cspReport: 'other', media: 'media', webSocket: 'websocket', other: 'other'
};

const PROMPT_PERMISSIONS = new Set([
  'media', 'geolocation', 'notifications', 'clipboard-read', 'midi', 'midiSysex', 'pointerLock',
  'display-capture', 'serial', 'hid', 'usb', 'bluetooth', 'idle-detection', 'keyboardLock', 'local-fonts',
  'window-management', 'speaker-selection', 'storage-access', 'top-level-storage-access', 'fileSystem', 'unknown'
]);
const AUTO_ALLOW = new Set(['fullscreen', 'clipboard-sanitized-write', 'screen-wake-lock', 'system-wake-lock', 'background-sync', 'persistent-storage']);
const AUTO_DENY = new Set(['openExternal', 'web-app-installation', 'payment-handler', 'automatic-fullscreen', 'captured-surface-control', 'ar', 'vr', 'nfc']);

function permissionKey(permission, details) {
  if (permission === 'media') {
    const types = (details && Array.isArray(details.mediaTypes) ? details.mediaTypes : []).slice().sort();
    if (types.length === 1 && types[0] === 'video') return 'camera';
    if (types.length === 1 && types[0] === 'audio') return 'microphone';
    return 'camera+microphone';
  }
  if (permission === 'clipboard-read') return 'clipboard';
  if (permission === 'midiSysex' || permission === 'midi') return 'midi';
  return permission;
}

function isThirdParty(urlA, urlB) {
  const a = getHostname(urlA), b = getHostname(urlB);
  if (!a || !b) return false;
  if (a === b) return false;
  return siteKey(a) !== siteKey(b);
}

/** Per-session network policy: ad/tracker filtering, URLhaus, cookie policy, permissions. */
class NetworkController extends EventEmitter {
  constructor(ctx, ses, { isPrivate = false, privateTag = '' } = {}) {
    super();
    this.ctx = ctx;
    this.session = ses;
    this.isPrivate = isPrivate;
    this.privateTag = privateTag;
    // Private windows keep permission decisions in memory only.
    this.memoryPermissions = isPrivate ? new Map() : null;
    this._closed = false;
    this._installWebRequest();
    this._installPermissions();
  }

  get settings() { return this.ctx.settings; }
  get filters() { return this.ctx.filters; }
  get blocklist() { return this.ctx.blocklist; }

  _isHttp(url) {
    return typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('ws://') || url.startsWith('wss://'));
  }

  isWhitelisted(hostname) {
    if (!hostname) return false;
    const list = this.settings.get('privacy.whitelist', []);
    const h = hostname.toLowerCase();
    return list.some((d) => domainMatches(h, d));
  }

  isAdblockActiveFor(url) {
    if (!this.settings.get('privacy.adblockEnabled', true)) return false;
    const host = getHostname(url);
    if (!host) return false;
    return !this.isWhitelisted(host);
  }

  /** Used by Tab before navigating / on redirects. */
  shouldBlockNavigation(url) {
    if (!this._isHttp(url) || !url.startsWith('http')) return false;
    if (!this.settings.get('privacy.blocklistEnabled', true)) return false;
    const host = getHostname(url);
    if (!host || this.isWhitelisted(host)) return false;
    return this.blocklist.isListed(host);
  }

  async setSiteProtection(hostname, enabled) {
    const cur = this.settings.get('privacy.whitelist', []).slice();
    const h = String(hostname || '').toLowerCase();
    if (!h) return;
    const idx = cur.indexOf(h);
    if (enabled) { if (idx >= 0) cur.splice(idx, 1); }
    else if (idx < 0) cur.push(h);
    this.settings.set('privacy.whitelist', cur, { immediate: true });
    this.emit('policy-changed');
    return enabled;
  }

  getCosmeticCss(url) {
    if (!this.settings.get('privacy.cosmetic', true)) return '';
    if (!this.isAdblockActiveFor(url)) return '';
    const host = getHostname(url);
    if (!host) return '';
    try { return this.filters.engine.getCosmeticCss(host); } catch (_) { return ''; }
  }

  _topUrl(details) {
    try {
      if (details.webContents && !details.webContents.isDestroyed()) {
        const u = details.webContents.getURL();
        if (u) return u;
      }
    } catch (_) { /* ignore */ }
    return details.referrer || details.url || '';
  }

  _installWebRequest() {
    const ses = this.session;
    const wc = () => this.ctx.windowManager;
    try {
      ses.webRequest.onBeforeRequest((details, callback) => {
        try {
          if (!this._isHttp(details.url)) { callback({}); return; }
          if (details.resourceType === 'mainFrame') {
            if (this.settings.get('privacy.blocklistEnabled', true) && !this.isWhitelisted(getHostname(details.url)) && this.blocklist.isListed(getHostname(details.url))) {
              callback({ cancel: true });
              return;
            }
          }
          if (!this.settings.get('privacy.adblockEnabled', true)) { callback({}); return; }
          const topUrl = this._topUrl(details);
          const host = getHostname(topUrl) || getHostname(details.url);
          if (this.isWhitelisted(host)) { callback({}); return; }
          const type = RESOURCE_TYPE_MAP[details.resourceType] || 'other';
          const thirdParty = details.resourceType === 'mainFrame' ? false : isThirdParty(details.url, topUrl || details.url);
          const match = this.filters.engine.match({ url: details.url, sourceUrl: topUrl || details.url, type, thirdParty });
          if (match.blocked) {
            const siteHost = getHostname(topUrl) || getHostname(details.url);
            this.ctx.recordBlocked(siteHost, 1);
            this.emit('blocked', { site: siteHost, url: details.url, rule: match.rule ? match.rule.raw : '', type });
            callback({ cancel: true });
            return;
          }
        } catch (err) {
          log().warn('onBeforeRequest error', err.message);
        }
        callback({});
      });

      ses.webRequest.onBeforeSendHeaders((details, callback) => {
        try {
          const headers = details.requestHeaders || {};
          const policy = this.settings.get('privacy.cookiesPolicy', 'allow');
          if (policy !== 'allow' && this._isHttp(details.url)) {
            const topUrl = this._topUrl(details);
            const block = policy === 'all' || (policy === 'third' && details.resourceType !== 'mainFrame' && isThirdParty(details.url, topUrl));
            if (block) {
              for (const key of Object.keys(headers)) if (key.toLowerCase() === 'cookie') delete headers[key];
            }
          }
          callback({ requestHeaders: headers });
        } catch (_) { callback({}); }
      });

      ses.webRequest.onHeadersReceived((details, callback) => {
        try {
          const headers = details.responseHeaders || {};
          const policy = this.settings.get('privacy.cookiesPolicy', 'allow');
          if (policy !== 'allow' && this._isHttp(details.url)) {
            const topUrl = this._topUrl(details);
            const block = policy === 'all' || (policy === 'third' && details.resourceType !== 'mainFrame' && isThirdParty(details.url, topUrl));
            if (block) {
              for (const key of Object.keys(headers)) if (key.toLowerCase() === 'set-cookie') delete headers[key];
            }
          }
          callback({ responseHeaders: headers });
        } catch (_) { callback({}); }
      });
    } catch (err) {
      log().error('webRequest install failed', err);
    }
  }

  _decisions(origin) {
    const all = this.isPrivate ? null : this.settings.get('privacy.sitePermissions', {});
    return ((all && all[origin]) || {});
  }

  _getDecision(origin, key) {
    if (this.isPrivate) {
      const m = this.memoryPermissions.get(origin);
      return m && m[key] !== undefined ? m[key] : undefined;
    }
    const all = this.settings.get('privacy.sitePermissions', {});
    return all[origin] && all[origin][key] !== undefined ? all[origin][key] : undefined;
  }

  _setDecision(origin, key, value) {
    if (this.isPrivate) {
      const m = this.memoryPermissions.get(origin) || {};
      m[key] = value;
      this.memoryPermissions.set(origin, m);
      return;
    }
    const all = { ...this.settings.get('privacy.sitePermissions', {}) };
    all[origin] = { ...(all[origin] || {}), [key]: value };
    this.settings.set('privacy.sitePermissions', all, { immediate: true });
  }

  setSitePermission(origin, key, value) {
    // value: true | false | null (null removes the decision)
    if (value === null) {
      const all = { ...this.settings.get('privacy.sitePermissions', {}) };
      if (all[origin]) { delete all[origin][key]; if (Object.keys(all[origin]).length === 0) delete all[origin]; }
      this.settings.set('privacy.sitePermissions', all, { immediate: true });
      return;
    }
    this._setDecision(origin, key, !!value);
  }

  _installPermissions() {
    const ses = this.session;
    try {
      ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
        const origin = (() => { try { return new URL(details.requestingUrl || (webContents && webContents.getURL()) || '').origin; } catch (_) { return ''; } })();
        const key = permissionKey(permission, details);
        if (AUTO_ALLOW.has(permission)) { callback(true); return; }
        if (AUTO_DENY.has(permission) || !PROMPT_PERMISSIONS.has(permission)) { callback(false); return; }
        if (!origin || origin === 'null') { callback(false); return; }
        const existing = this._getDecision(origin, key);
        if (existing !== undefined) { callback(existing); return; }
        const denied = setTimeout(() => { try { callback(false); } catch (_) {} }, 120000);
        const respond = (allow, remember = true) => {
          clearTimeout(denied);
          if (remember) this._setDecision(origin, key, !!allow);
          try { callback(!!allow); } catch (_) { /* already answered */ }
        };
        this.emit('permission-request', {
          origin, permission, key, webContents, details: { mediaTypes: details.mediaTypes || [] }, respond
        });
      });

      ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
        if (AUTO_ALLOW.has(permission)) return true;
        if (AUTO_DENY.has(permission) || !PROMPT_PERMISSIONS.has(permission)) return false;
        let origin = '';
        try { origin = new URL(requestingOrigin || (details && details.requestingUrl) || '').origin; } catch (_) { origin = ''; }
        if (!origin || origin === 'null') return false;
        const key = permission === 'media' && details && details.mediaType ? permissionKey('media', { mediaTypes: [details.mediaType] }) : permissionKey(permission, details);
        return this._getDecision(origin, key) === true;
      });
    } catch (err) { log().error('permission handlers install failed', err); }
  }

  applyProxy(proxy) {
    // Browser-only proxy (NOT a system VPN). Rules come from settings.privacy.proxy.
    if (!proxy || !proxy.enabled || !proxy.host) return this.session.setProxy({ mode: 'direct' });
    const scheme = proxy.scheme || 'socks5';
    const port = Number(proxy.port) || 1080;
    const rules = proxy.mode === 'pac' && proxy.pacUrl ? proxy.pacUrl : `${scheme}://${proxy.host}:${port}`;
    return this.session.setProxy(proxy.mode === 'pac' && proxy.pacUrl ? { mode: 'pac_script', pacScript: proxy.pacUrl } : { mode: 'fixed_servers', proxyRules: rules, proxyBypassRules: proxy.bypass || '<local>' });
  }

  countBlockedFor(url) {
    const host = getHostname(url);
    return this.ctx.stats.get('adblock.blockedBySite', {})[host] || 0;
  }
}

module.exports = { NetworkController, RESOURCE_TYPE_MAP, permissionKey, isThirdParty };
