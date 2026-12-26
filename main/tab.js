'use strict';
// One browser tab. Owns a lazily created WebContentsView; sleeping destroys the view and keeps metadata.
const path = require('path');
const { WebContentsView, app } = require('electron');
const { isInternalUrl, displayUrl, getHostname } = require('./url-utils');
const { log } = require('./logger');

const PRELOAD_DIR = path.join(__dirname, '..', 'preload');
const ALLOWED_SCHEME = /^(https?:|pelix:|chrome-extension:)/i;
const ERROR_CODES = {
  '-2': 'failed', '-6': 'file_not_found', '-7': 'timed_out', '-21': 'network_changed', '-100': 'connection_closed',
  '-101': 'connection_reset', '-102': 'connection_refused', '-105': 'name_not_resolved', '-106': 'internet_disconnected',
  '-109': 'address_unreachable', '-118': 'connection_timed_out', '-130': 'proxy_connection_failed', '-200': 'cert_common_name_invalid',
  '-201': 'cert_date_invalid', '-202': 'cert_authority_invalid', '-207': 'cert_weak_signature_algorithm', '-300': 'invalid_url',
  '-324': 'empty_response', '-501': 'insecure_response', '-20': 'blocked_by_client', crashed: 'crashed', killed: 'crashed',
  oom: 'crashed', 'launch-failed': 'crashed', 'integrity-failure': 'crashed'
};

function isAllowedUrl(url) {
  return typeof url === 'string' && ALLOWED_SCHEME.test(url);
}

function errorPageUrl(error) {
  return `pelix://error/?url=${encodeURIComponent(error.url || '')}&code=${encodeURIComponent(String(error.code || ''))}&desc=${encodeURIComponent(error.description || '')}`;
}

function blockedPageUrl(url) {
  return `pelix://blocked/?url=${encodeURIComponent(url)}&reason=malware`;
}

let nextTabSeq = 1;

class Tab {
  constructor(controller, opts = {}) {
    this.controller = controller;
    this.id = opts.id || `t${nextTabSeq++}`;
    this.workspaceId = opts.workspaceId || 'default';
    this.url = opts.url || 'pelix://newtab/';
    this.title = opts.title || '';
    this.favicon = opts.favicon || '';
    this.pinned = !!opts.pinned;
    this.muted = !!opts.muted;
    this.asleep = false;
    this.audible = false;
    this.loading = !!opts.loading;
    this.zoom = Number(opts.zoom) || 0;
    this.groupId = opts.groupId || '';
    this.error = null;
    this.blockedUrl = '';
    this.crashed = false;
    this.createdAt = Date.now();
    this.lastActiveAt = Date.now();
    this.view = null;
    this.wc = null;
    this._internal = false;
    this._showingError = false;
    this._cssKey = null;
    this._historyUrl = '';
    this._lastTitleForHistory = '';
    if (opts.asleep && /^https?:/i.test(this.url)) {
      this.asleep = true;
      this.pinned = !!opts.pinned;
    }
  }

  get isPrivate() { return this.controller.isPrivate; }
  get host() { return getHostname(this.url); }
  get displayUrl() { return displayUrl(this.url); }

  // ── View lifecycle ────────────────────────────────────────────
  ensureView() {
    if (this.view && this.wc && !this.wc.isDestroyed()) return this.view;
    this._internal = this._showingError || isInternalUrl(this.url);
    const profile = this.controller.app.perf ? this.controller.app.perf.activeProfile() : { backgroundThrottling: true };
    const view = new WebContentsView({
      webPreferences: {
        session: this.controller.sessionForWorkspace ? this.controller.sessionForWorkspace(this.workspaceId) : this.controller.session,
        preload: path.join(PRELOAD_DIR, this._internal ? 'internal-preload.js' : 'page-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        navigateOnDragDrop: false,
        safeDialogs: true,
        spellcheck: false,
        enableWebSQL: false,
        backgroundThrottling: profile.backgroundThrottling !== false,
        autoplayPolicy: 'document-user-activation-required',
        devTools: true
      }
    });
    view.setBackgroundColor('#0b0b0f');
    this.view = view;
    this.wc = view.webContents;
    this.crashed = false;
    try { if (this.muted) this.wc.setAudioMuted(true); } catch (_) {}
    try { if (this.zoom) this.wc.setZoomLevel(this.zoom); } catch (_) {}
    try { if (this.wc.setBackgroundThrottling) this.wc.setBackgroundThrottling(profile.backgroundThrottling !== false); } catch (_) {}
    this.controller.attachTabView(this, view);
    this._bind();
    // A newly created view starts at about:blank; load the tab's current target into it.
    this._loadIntoView();
    return view;
  }

  _bind() {
    const wc = this.wc;
    const ctrl = this.controller;
    const push = () => ctrl.tabsChanged();

    wc.on('did-start-loading', () => {
      this.loading = true;
      push();
    });

    wc.on('did-stop-loading', () => {
      this.loading = false;
      this.updateNavState();
      push();
    });

    wc.on('did-start-navigation', (event, url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) {
        const target = event && event.url ? event.url : url;
        if (target && !target.startsWith('pelix://error')) this._cssKey = null;
      }
    });

    wc.on('did-navigate', (event, url, httpResponseCode, httpStatusText) => {
      if (this._showingError && url.startsWith('pelix://error')) return;
      this.url = url;
      this.error = null;
      this.blockedUrl = '';
      this._showingError = false;
      this.crashed = false;
      this.title = this.title || displayUrl(url);
      this._recordHistory();
      this.updateNavState();
      push();
    });

    wc.on('did-navigate-in-page', (event, url, isMainFrame) => {
      if (!isMainFrame) return;
      if (this._showingError) return;
      this.url = url;
      this.updateNavState();
      push();
    });

    wc.on('page-title-updated', (event, title) => {
      const next = String(title || '').trim();
      if (next) this.title = next.slice(0, 400);
      this._recordHistory();
      push();
    });

    wc.on('page-favicon-updated', (event, favicons) => {
      const list = Array.isArray(favicons) ? favicons : [];
      const valid = list.filter((f) => typeof f === 'string' && /^(https?:|data:image\/)/i.test(f));
      if (valid.length) {
        this.favicon = valid[valid.length - 1].slice(0, 4096);
        this._recordHistory();
        push();
      }
    });

    wc.on('dom-ready', () => { this.applyCosmetic().catch(() => {}); push(); });
    wc.on('did-finish-load', () => { this.applyCosmetic().catch(() => {}); this.updateNavState(); push(); });

    wc.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      const target = validatedURL || this.url;
      if (errorCode === -3) return; // aborted (new navigation started)
      if (this._showingError && target.startsWith('pelix://error')) return;
      this.loading = false;
      if (errorCode === -20 && /^https?:/i.test(target) && ctrl.network.shouldBlockNavigation(target)) {
        this.navigate(target);
        return;
      }
      if (target.startsWith('pelix://')) {
        log().warn('Internal page failed to load', target, errorCode, errorDescription);
        this.error = { url: target, code: errorCode, description: errorDescription || '' };
        push();
        return;
      }
      this.showError(target, errorCode, errorDescription);
    });

    wc.on('render-process-gone', (event, details) => {
      log().warn('Renderer gone', this.id, this.url, details && details.reason, details && details.exitCode);
      if (this._showingError) return;
      const code = details && details.reason ? details.reason : 'crashed';
      this.destroyView();
      this.showError(this.url, code, `Renderer process ${code}`);
    });

    wc.on('audio-state-changed', (event, params) => {
      const audible = event && event.audible !== undefined ? event.audible : !!(params && params.audible);
      if (this.audible !== audible) { this.audible = audible; if (audible) this.lastActiveAt = Date.now(); push(); }
    });

    wc.on('focus', () => ctrl.onTabFocus(this));

    wc.on('before-input-event', (event, input) => ctrl.onBeforeInput(wc, input, event, this));

    wc.on('context-menu', (event, params) => ctrl.showPageContextMenu(this, params));

    wc.on('enter-html-full-screen', () => ctrl.setHtmlFullscreen(true));
    wc.on('leave-html-full-screen', () => ctrl.setHtmlFullscreen(false));

    wc.on('zoom-changed', (event, zoomDirection) => {
      const step = zoomDirection === 'in' ? 0.5 : -0.5;
      this.setZoomLevel(Math.max(-5, Math.min(5, this.zoom + step)));
    });

    wc.setWindowOpenHandler((details) => {
      try {
        const url = details.url;
        if (isAllowedUrl(url)) {
          const background = details.disposition === 'background-tab';
          ctrl.tabs.create({ url, background, workspaceId: this.workspaceId, openerId: this.id });
        }
      } catch (err) { log().warn('window open handler failed', err.message); }
      return { action: 'deny' };
    });

    wc.on('will-navigate', (details, legacyUrl) => {
      const url = details && details.url ? details.url : legacyUrl;
      if (!url) return;
      if (!ALLOWED_SCHEME.test(url)) { details.preventDefault(); return; }
      // Web content must not navigate itself to privileged internal pages; internal pages may navigate among themselves.
      if (isInternalUrl(url)) {
        if (!this._internal) details.preventDefault();
        return;
      }
      if (/^https?:/i.test(url) && ctrl.network.shouldBlockNavigation(url)) {
        details.preventDefault();
        this.navigate(url);
      }
    });

    wc.on('will-redirect', (details, legacyUrl) => {
      const url = details && details.url ? details.url : legacyUrl;
      if (!url || !/^https?:/i.test(url)) return;
      if (ctrl.network.shouldBlockNavigation(url)) {
        details.preventDefault();
        this.navigate(url);
      }
    });
  }

  _loadIntoView() {
    const wc = this.wc;
    if (!wc || wc.isDestroyed()) return;
    let target;
    if (this._showingError && this.error) target = errorPageUrl(this.error);
    else target = this.url;
    if (!target) return;
    this.loading = true;
    wc.loadURL(target).catch((err) => {
      if (err && err.code === 'ERR_ABORTED') return;
      log().debug('loadURL rejected', target, err && err.message);
    });
  }

  // ── Navigation ────────────────────────────────────────────────
  navigate(url) {
    if (!isAllowedUrl(url)) return false;
    this.error = null;
    this._showingError = false;
    this.blockedUrl = '';
    if (/^https?:/i.test(url) && this.controller.network.shouldBlockNavigation(url)) {
      this.blockedUrl = url;
      const target = blockedPageUrl(url);
      this.url = target;
      this._goInternalUrl(target);
      return true;
    }
    const internal = isInternalUrl(url);
    this.url = url;
    if (this.view && this.wc && !this.wc.isDestroyed() && this._internal !== internal) this.destroyView();
    const existed = !!(this.view && this.wc && !this.wc.isDestroyed());
    this._internal = internal;
    this.asleep = false;
    this.ensureView(); // creates and loads the view when it was sleeping or recreated
    if (existed) this._loadIntoView();
    this.controller.tabStateChanged(this);
    return true;
  }

  _goInternalUrl(target) {
    if (this.view && this.wc && !this.wc.isDestroyed() && !this._internal) this.destroyView();
    const existed = !!(this.view && this.wc && !this.wc.isDestroyed());
    this._internal = true;
    this.asleep = false;
    this.ensureView();
    if (existed) this._loadIntoView();
    this.controller.tabStateChanged(this);
  }

  showError(failedUrl, code, description) {
    this.error = { url: failedUrl, code: code === undefined ? 'failed' : code, description: description || '' };
    this._showingError = true;
    this.loading = false;
    if (this.wc && !this.wc.isDestroyed() && !this._internal) this.destroyView();
    const existed = !!(this.view && this.wc && !this.wc.isDestroyed());
    this._internal = true;
    this.ensureView();
    if (existed) this._loadIntoView();
    this.controller.tabsChanged();
  }

  reload(ignoreCache = false) {
    if (this.asleep) { this.asleep = false; this.controller.tabsChanged(); return; }
    if (this.error && this._showingError) { this.navigate(this.error.url || this.url); return; }
    if (!this.wc || this.wc.isDestroyed()) { this.controller.tabsChanged(); return; }
    try {
      if (ignoreCache) this.wc.reloadIgnoringCache(); else this.wc.reload();
    } catch (err) { log().warn('reload failed', err.message); }
  }

  stop() { try { if (this.wc && !this.wc.isDestroyed()) this.wc.stop(); } catch (_) {} }

  goBack() {
    if (this.asleep || !this.wc || this.wc.isDestroyed()) return;
    if (this.wc.navigationHistory.canGoBack()) this.wc.navigationHistory.goBack();
  }

  goForward() {
    if (this.asleep || !this.wc || this.wc.isDestroyed()) return;
    if (this.wc.navigationHistory.canGoForward()) this.wc.navigationHistory.goForward();
  }

  updateNavState() {
    const wc = this.wc;
    if (!wc || wc.isDestroyed()) { this.canGoBack = false; this.canGoForward = false; return; }
    try {
      this.canGoBack = wc.navigationHistory.canGoBack();
      this.canGoForward = wc.navigationHistory.canGoForward();
      this.loading = wc.isLoading();
    } catch (_) { this.canGoBack = false; this.canGoForward = false; }
  }

  _recordHistory() {
    if (this._showingError) return;
    if (this.isPrivate) return;
    if (!/^https?:/i.test(this.url)) return;
    if (this._showingError) return;
    if (this.url === this._historyUrl && this.title === this._lastTitleForHistory && this.favicon) return;
    this._historyUrl = this.url;
    this._lastTitleForHistory = this.title;
    try { this.controller.ctx.history.add({ url: this.url, title: this.title || displayUrl(this.url), favicon: this.favicon }); } catch (_) {}
  }

  // ── Page features ─────────────────────────────────────────────
  async applyCosmetic() {
    const wc = this.wc;
    if (!wc || wc.isDestroyed()) return;
    if (this._showingError || this._internal) return;
    const url = this.url;
    if (!/^https?:/i.test(url)) return;
    let css = '';
    try { css = this.controller.network.getCosmeticCss(url); } catch (_) { css = ''; }
    try {
      if (this._cssKey) {
        const old = this._cssKey; this._cssKey = null;
        await wc.removeInsertedCSS(old).catch(() => {});
      }
      if (css && this.wc === wc && !wc.isDestroyed()) {
        this._cssKey = await wc.insertCSS(css, { cssOrigin: 'user' });
        const selectors = css.split('\n').filter(Boolean).length;
        if (selectors > 0 && this.controller.ctx.stats) {
          const st = this.controller.ctx.stats.data.adblock;
          st.cosmeticTotal = (st.cosmeticTotal || 0) + selectors;
          this.controller.ctx.stats.scheduleSave();
        }
      }
    } catch (err) { log().debug('cosmetic css failed', err.message); }
  }

  setZoomLevel(level) {
    this.zoom = Math.max(-5, Math.min(5, Number(level) || 0));
    try { if (this.wc && !this.wc.isDestroyed()) this.wc.setZoomLevel(this.zoom); } catch (_) {}
    this.controller.tabsChanged();
  }

  setMuted(muted) {
    this.muted = !!muted;
    try { if (this.wc && !this.wc.isDestroyed()) this.wc.setAudioMuted(this.muted); } catch (_) {}
    this.controller.tabsChanged();
  }

  async setPictureInPicture() {
    if (this.asleep || !this.wc || this.wc.isDestroyed()) return { ok: false, error: 'tab_unavailable' };
    const code = `(function(){
      var vids = Array.prototype.slice.call(document.querySelectorAll('video'));
      if (!vids.length) return 'no_video';
      var v = vids.find(function(x){ return !x.paused && !x.ended && x.readyState > 2; }) || vids.find(function(x){ return x.readyState > 0; }) || vids[0];
      try {
        if (document.pictureInPictureElement) { document.exitPictureInPicture(); return 'exited'; }
        if (v.disablePictureInPicture) return 'disabled';
        if (!document.pictureInPictureEnabled) return 'unsupported';
        if (!v.paused) { v.requestPictureInPicture().catch(function(){}); return 'entered'; }
        v.muted = false;
        var p = v.play();
        if (p && p.then) p.then(function(){ v.requestPictureInPicture().catch(function(){}); }).catch(function(){});
        return 'entered';
      } catch (e) { return 'error'; }
    })()`;
    try {
      const result = await this.wc.executeJavaScript(code, true);
      return { ok: result === 'entered' || result === 'exited', result };
    } catch (err) { return { ok: false, error: err.message }; }
  }

  // ── Sleep / wake / destroy ────────────────────────────────────
  async measureMemoryKb() {
    if (!this.wc || this.wc.isDestroyed()) return 0;
    try {
      const info = await this.wc.getProcessMemoryInfo();
      return Math.round((info && (info.residentSet || info.private || 0)) || 0);
    } catch (_) { return 0; }
  }

  destroyView() {
    const view = this.view;
    const wc = this.wc;
    this.view = null;
    this.wc = null;
    this._cssKey = null;
    if (view) {
      try { this.controller.detachTabView(this, view); } catch (_) {}
      try { if (wc && !wc.isDestroyed()) wc.close(); } catch (_) {}
    }
  }

  /** Called by the controller: the view was destroyed for sleep. Returns measured freed KiB. */
  markAsleep(freedKb) {
    this.asleep = true;
    this.audible = false;
    this.loading = false;
    this.updateNavState();
    return freedKb || 0;
  }

  dispose() {
    this.destroyView();
  }

  serialize() {
    return {
      id: this.id, url: this.url, title: this.title, favicon: this.favicon, pinned: this.pinned,
      muted: this.muted, groupId: this.groupId, workspaceId: this.workspaceId, zoom: this.zoom,
      asleep: this.asleep && /^https?:/i.test(this.url)
    };
  }

  snapshot() {
    return {
      id: this.id, url: this.url, title: this.title || (this.url.startsWith('pelix://') ? '' : displayUrl(this.url)),
      favicon: this.favicon, pinned: this.pinned, muted: this.muted, asleep: this.asleep, audible: this.audible,
      loading: this.loading, groupId: this.groupId, workspaceId: this.workspaceId, canGoBack: !!this.canGoBack,
      canGoForward: !!this.canGoForward, zoom: this.zoom, error: this.error ? { ...this.error } : null,
      blockedUrl: this.blockedUrl || '', crashed: this.crashed, isInternal: isInternalUrl(this.url) || this._showingError
    };
  }
}

module.exports = { Tab, isAllowedUrl, errorPageUrl, blockedPageUrl, ERROR_CODES, PRELOAD_DIR };
