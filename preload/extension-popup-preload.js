'use strict';
// Sandboxed preload for extension action popups (chrome-extension://<id>/<default_popup>).
// 1) Gives the popup page an active-tab answer for chrome.tabs.query(...) because Electron does not
//    treat PELIX WebContentsView tabs as active browser tabs for the extension tabs API.
// 2) Reports the popup content size so main can fit the popup view (Chrome-like 800x600 cap).
// 3) Closes the popup on Escape.
const { ipcRenderer, webFrame } = require('electron');

let popupInfo = null;
try { popupInfo = ipcRenderer.sendSync('pelix-ext-popup-info') || null; } catch (_) { popupInfo = null; }

// Serialized and executed in the page's main world before the extension's own scripts run.
// It must be self-contained (no references to outer scope).
function pelixPopupTabsBridge(info) {
  try {
    const tabs = window.chrome && window.chrome.tabs;
    if (!tabs || typeof tabs.query !== 'function' || tabs.query.__pelixBridge) return;
    const originalQuery = tabs.query.bind(tabs);
    const EXT_RE = /^chrome-extension:/i;
    const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = (value, pattern) => {
      if (Array.isArray(pattern)) return pattern.some((p) => matches(value, p));
      if (typeof pattern !== 'string') return true;
      const v = String(value || '');
      if (!pattern.includes('*')) return v === pattern;
      try { return new RegExp('^' + pattern.split('*').map(escapeRe).join('.*') + '$').test(v); } catch (_) { return true; }
    };
    const norm = (t, active) => Object.assign({}, t, { active: !!active, highlighted: !!active, selected: !!active });
    const synthetic = () => ({
      id: -1, index: info.index || 0, windowId: info.windowId, title: info.title || '', url: info.url || '',
      active: true, highlighted: true, selected: true, pinned: !!info.pinned, incognito: false,
      status: 'complete', audible: false, muted: false, discarded: false
    });
    const buildList = (raw, q) => {
      const rows = Array.isArray(raw) ? raw.filter((t) => t && !(typeof t.url === 'string' && EXT_RE.test(t.url))) : [];
      let activeTab = null;
      let winKey = null;
      let rest = [];
      if (info) {
        const idx = rows.findIndex((t) => t.url === info.url && t.windowId !== undefined && t.windowId !== null);
        if (idx >= 0) {
          const real = rows[idx];
          winKey = real.windowId;
          activeTab = norm(real, true);
          activeTab.url = info.url;
          activeTab.title = info.title || real.title || '';
          rows.splice(idx, 1);
        } else {
          activeTab = synthetic();
        }
        rest = rows.map((t) => norm(t, false));
      } else {
        rest = rows.map((t) => norm(t, false));
      }
      const onlyWindow = q.currentWindow === true || q.lastFocusedWindow === true;
      if (onlyWindow) rest = winKey !== null ? rest.filter((t) => t.windowId === winKey) : [];
      let out = activeTab ? [activeTab].concat(rest) : rest.slice();
      if (q.active === true) out = out.filter((t) => t.active === true);
      else if (q.active === false) out = out.filter((t) => t.active !== true);
      if (q.windowId !== undefined && q.windowId !== null) out = out.filter((t) => t.windowId === q.windowId);
      if (q.url !== undefined) out = out.filter((t) => matches(t.url, q.url));
      if (q.title !== undefined) out = out.filter((t) => matches(t.title, q.title));
      if (q.status !== undefined) out = out.filter((t) => (q.status === 'loading' ? t.loading === true : q.status === 'complete' ? !t.loading : true));
      if (q.pinned !== undefined) out = out.filter((t) => !!t.pinned === !!q.pinned);
      if (q.audible !== undefined) out = out.filter((t) => !!t.audible === !!q.audible);
      if (q.muted !== undefined) out = out.filter((t) => !!t.muted === !!q.muted);
      if (q.highlighted !== undefined) out = out.filter((t) => !!t.highlighted === !!q.highlighted);
      if (q.discarded !== undefined) out = out.filter((t) => !!t.discarded === !!q.discarded);
      return out;
    };
    const bridge = function (query, cb) {
      const q = query && typeof query === 'object' ? query : {};
      let done = false;
      let last = [];
      let resolvePromise = null;
      const finish = (out) => {
        if (done) { if (resolvePromise) resolvePromise(out); return; }
        done = true;
        last = out;
        if (typeof cb === 'function') {
          try { cb(out); } catch (err) { setTimeout(() => { throw err; }, 0); }
        } else if (resolvePromise) resolvePromise(out);
      };
      try {
        originalQuery({}, (all) => {
          let out = [];
          try { out = buildList(all, q); } catch (_) { out = []; }
          finish(out);
        });
      } catch (_) { finish([]); }
      if (typeof cb === 'function') return;
      return new Promise((res) => { resolvePromise = res; if (done) res(last); });
    };
    bridge.__pelixBridge = true;
    tabs.query = bridge;
    if (typeof tabs.get === 'function' && info) {
      const originalGet = tabs.get.bind(tabs);
      tabs.get = function (id, cb) {
        if (id === -1) {
          const tab = synthetic();
          if (typeof cb === 'function') { setTimeout(() => cb(tab), 0); return; }
          return Promise.resolve(tab);
        }
        return originalGet(id, cb);
      };
    }
  } catch (_) { /* keep Electron's original API */ }
}

try {
  const source = `(${pelixPopupTabsBridge.toString()})(${JSON.stringify(popupInfo)})`;
  webFrame.executeJavaScript(source).catch(() => {});
} catch (_) {}

// Escape closes the popup unless the page already handled it.
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.defaultPrevented) {
    try { ipcRenderer.send('pelix-ext-popup-command', 'close'); } catch (_) {}
  }
}, false);

// ── Content size reporting ──────────────────────────────────────
// Measures the visual content extent instead of body.scrollWidth: a block body always fills the
// viewport, so scrollWidth would just echo the current view width and the popup could never shrink.
let sizeTimer = 0;
let lastSize = '';
function measurePopup() {
  sizeTimer = 0;
  try {
    const body = document.body;
    if (!body) return;
    const cs = getComputedStyle(body);
    const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
    const extraR = Math.max(0, px(cs.paddingRight)) + Math.max(0, px(cs.borderRightWidth)) + Math.max(0, px(cs.marginRight));
    const extraB = Math.max(0, px(cs.paddingBottom)) + Math.max(0, px(cs.borderBottomWidth)) + Math.max(0, px(cs.marginBottom));
    let maxR = -Infinity, maxB = -Infinity, any = false;
    const add = (r) => {
      if (!r || !(r.width > 0) || !(r.height > 0)) return;
      if (r.right > maxR) maxR = r.right;
      if (r.bottom > maxB) maxB = r.bottom;
      any = true;
    };
    try {
      const range = document.createRange();
      range.selectNodeContents(body);
      add(range.getBoundingClientRect());
    } catch (_) {}
    const nodes = body.querySelectorAll('*');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'META' || tag === 'TEMPLATE' || tag === 'BASE' || tag === 'TITLE') continue;
      let ecs;
      try { ecs = getComputedStyle(el); } catch (_) { continue; }
      if (!ecs || ecs.display === 'none' || ecs.visibility === 'hidden' || ecs.visibility === 'collapse') continue;
      // Fixed elements belong to the viewport, not to the scrollable content box.
      if (ecs.position === 'fixed') continue;
      add(el.getBoundingClientRect());
    }
    let width, height;
    if (any) {
      width = Math.ceil(maxR + extraR);
      height = Math.ceil(maxB + extraB);
    } else {
      const br = body.getBoundingClientRect();
      width = Math.ceil(br.width + Math.max(0, px(cs.marginLeft)) + extraR);
      height = Math.ceil(br.height + Math.max(0, px(cs.marginTop)) + extraB);
    }
    if (!(width > 0) || !(height > 0)) return;
    const sig = `${width}x${height}`;
    if (sig === lastSize) return;
    lastSize = sig;
    ipcRenderer.send('pelix-ext-popup-size', { width, height });
  } catch (_) {}
}
function scheduleMeasure() {
  if (sizeTimer) return;
  sizeTimer = setTimeout(measurePopup, 24);
}
function initMeasure() {
  try {
    measurePopup();
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(scheduleMeasure);
      if (document.body) ro.observe(document.body);
      ro.observe(document.documentElement);
    }
    if (window.MutationObserver) {
      const mo = new MutationObserver(scheduleMeasure);
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
    }
    window.addEventListener('load', scheduleMeasure);
    window.addEventListener('resize', scheduleMeasure);
    // Late webfonts / images / async-rendered content.
    let polls = 0;
    const poll = setInterval(() => { polls++; scheduleMeasure(); if (polls >= 10) clearInterval(poll); }, 200);
  } catch (_) {}
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMeasure, { once: true }); else initMeasure();
