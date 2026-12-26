'use strict';
// Minimal bridge for untrusted web content (sandboxed, contextIsolated).
// 1) Password autofill + save prompt (DOM is shared with the page, so we work directly in this isolated world).
// 2) HTML5 Notification interception: notifications are rendered by the browser (native Windows toast), never directly by the page.
const { ipcRenderer, webFrame } = require('electron');

const IS_HTTP = location.protocol === 'http:' || location.protocol === 'https:';
const call = (method, payload) => ipcRenderer.invoke('pelix:call', method, payload || {}).catch((err) => ({ ok: false, error: String(err && err.message ? err.message : err) }));

if (IS_HTTP) {
  initNotifications();
  initPasswords();
}

// ───────────────────────────── Notifications ─────────────────────────────
function initNotifications() {
  let token = '';
  try {
    const buf = new Uint8Array(16);
    crypto.getRandomValues(buf);
    token = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch (_) {
    token = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  }
  const byMain = new Map(); // main notification id → page instance id

  const code = `(function(){
    var TOKEN = ${JSON.stringify(token)};
    if (window.__pelixNotifyInstalled) return;
    window.__pelixNotifyInstalled = true;
    var state = 'default';
    var seq = 0;
    var instances = new Map();
    var pendingPerm = [];
    function post(action, payload) {
      try { window.postMessage({ __pelixNotif: TOKEN, action: action, payload: payload || {} }, '*'); } catch (e) {}
    }
    function fire(inst, type) {
      var ev;
      try { ev = new Event(type); } catch (e) { ev = document.createEvent('Event'); ev.initEvent(type, false, false); }
      try { if (typeof inst['on' + type] === 'function') inst['on' + type](ev); } catch (e) {}
      try { inst.dispatchEvent(ev); } catch (e) {}
    }
    function PelixNotification(title, options) {
      if (!(this instanceof PelixNotification)) throw new TypeError("Failed to construct 'Notification': Please use the 'new' operator.");
      options = options && typeof options === 'object' ? options : {};
      this.title = String(title === undefined ? '' : title);
      this.body = options.body !== undefined ? String(options.body) : '';
      this.icon = options.icon ? String(options.icon) : '';
      this.badge = options.badge ? String(options.badge) : '';
      this.tag = options.tag ? String(options.tag) : '';
      this.data = options.data !== undefined ? options.data : null;
      this.silent = !!options.silent;
      this.dir = options.dir || 'auto';
      this.lang = options.lang || '';
      this.timestamp = options.timestamp || Date.now();
      this.onclick = null; this.onshow = null; this.onerror = null; this.onclose = null;
      this.__c = ++seq; this.__main = null; this.__closed = false;
      instances.set(this.__c, this);
      if (state === 'denied') {
        var self = this;
        setTimeout(function(){ self.__closed = true; instances.delete(self.__c); fire(self, 'error'); }, 0);
        return;
      }
      post('show', { c: this.__c, title: this.title, body: this.body, icon: this.icon, tag: this.tag, silent: this.silent });
    }
    try { PelixNotification.prototype = Object.create(EventTarget.prototype); PelixNotification.prototype.constructor = PelixNotification; } catch (e) {}
    PelixNotification.prototype.close = function () {
      if (this.__closed) return;
      this.__closed = true;
      post('close', { c: this.__c, mainId: this.__main });
      instances.delete(this.__c);
    };
    Object.defineProperty(PelixNotification, 'permission', { get: function () { return state; }, configurable: true });
    PelixNotification.requestPermission = function (callback) {
      var p = new Promise(function (resolve) { pendingPerm.push(resolve); post('requestPermission', {}); });
      if (typeof callback === 'function') p.then(function (s) { try { callback(s); } catch (e) {} });
      return p;
    };
    window.addEventListener('message', function (ev) {
      if (ev.source !== window) return;
      var d = ev.data;
      if (!d || d.__pelixNotifyReply !== TOKEN) return;
      var m = d.payload || {};
      if (d.action === 'permission') {
        state = m.state || 'denied';
        var cbs = pendingPerm.splice(0);
        for (var i = 0; i < cbs.length; i++) { try { cbs[i](state); } catch (e) {} }
      } else if (d.action === 'result') {
        var inst = instances.get(m.c);
        if (!inst) return;
        if (m.ok) { inst.__main = m.mainId; fire(inst, 'show'); }
        else { inst.__closed = true; instances.delete(m.c); fire(inst, 'error'); }
      } else if (d.action === 'click') {
        var a = instances.get(m.c);
        if (a) fire(a, 'click');
      } else if (d.action === 'close') {
        var b = instances.get(m.c);
        if (b) { b.__closed = true; instances.delete(m.c); fire(b, 'close'); }
      }
    });
    try { Object.defineProperty(window, 'Notification', { value: PelixNotification, configurable: true, writable: true }); }
    catch (e) { try { window.Notification = PelixNotification; } catch (e2) {} }
  })();`;
  try { webFrame.executeJavaScript(code).catch(() => {}); } catch (_) { /* ignore */ }

  const reply = (action, payload) => {
    try { window.postMessage({ __pelixNotifyReply: token, action, payload: payload || {} }, '*'); } catch (_) {}
  };

  window.addEventListener('message', (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    if (!d || typeof d !== 'object' || d.__pelixNotif !== token) return;
    const p = d.payload || {};
    if (d.action === 'show') {
      call('page.notification', { title: String(p.title || '').slice(0, 300), body: String(p.body || '').slice(0, 1200), tag: String(p.tag || '').slice(0, 100), icon: String(p.icon || '').slice(0, 2000) })
        .then((res) => {
          if (res && res.ok && res.id) {
            byMain.set(res.id, p.c);
            reply('result', { c: p.c, ok: true, mainId: res.id });
          } else reply('result', { c: p.c, ok: false });
        });
    } else if (d.action === 'close') {
      const id = p.mainId || [...byMain.entries()].find(([, c]) => c === p.c)?.[0];
      if (id) { byMain.delete(id); call('page.notifClose', { id }); }
    } else if (d.action === 'requestPermission') {
      call('page.notifRequest', {}).then((res) => reply('permission', { state: (res && res.state) || 'denied' }));
    }
  });

  ipcRenderer.on('pelix:event', (_e, msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'page-notify-click' || msg.type === 'page-notify-close') {
      const c = byMain.get(msg.id);
      if (c === undefined) return;
      byMain.delete(msg.id);
      reply(msg.type === 'page-notify-click' ? 'click' : 'close', { c });
    }
  });

  call('page.notifPermission', {}).then((res) => reply('permission', { state: (res && res.state) || 'denied' }));
}

// ───────────────────────────── Passwords ─────────────────────────────
function initPasswords() {
  if (window.top !== window) return; // only the top-level document shows autofill UI
  let host = null, root = null, menu = null;
  let current = { user: null, pass: null, anchor: null };
  let cached = { at: 0, status: 'none', items: [] };
  let lastSubmit = { key: '', at: 0 };

  const visible = (el) => {
    try {
      if (!el || !el.isConnected || el.disabled || el.readOnly) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none';
    } catch (_) { return false; }
  };
  const passType = (el) => (el.getAttribute('type') || 'text').toLowerCase() === 'password';
  const usableText = (el) => {
    if (!el || el.tagName !== 'INPUT') return false;
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    if (!['text', 'email', 'tel', ''].includes(t)) return false;
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (ac === 'one-time-code' || ac === 'new-password') return false;
    return visible(el);
  };
  const visiblePasswords = (scope) => [...(scope || document).querySelectorAll('input[type="password"]')].filter(visible);

  function findUsername(pass) {
    if (!pass) return null;
    const scope = pass.form || document;
    const inputs = [...scope.querySelectorAll('input')].filter(usableText);
    let best = null;
    for (const el of inputs) {
      // Username field must come before the password field in the document.
      const pos = pass.compareDocumentPosition(el);
      if ((pos & Node.DOCUMENT_POSITION_PRECEDING) && !(pos & Node.DOCUMENT_POSITION_CONTAINS)) best = el;
    }
    if (best) return best;
    // Fallback: a single visible text/email input in the same form.
    if (scope !== document) { const any = inputs.filter((el) => scope.contains(el)); if (any.length === 1) return any[0]; }
    return null;
  }

  function linkedPassword(userInput) {
    if (!userInput || !usableText(userInput)) return null;
    const scope = userInput.form || document;
    const list = visiblePasswords(scope);
    for (const p of list) {
      const pos = userInput.compareDocumentPosition(p);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return p;
    }
    return list[0] || null;
  }

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement('pelix-pwd-ui');
    host.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;';
    root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      .menu{position:fixed;box-sizing:border-box;background:#141319;color:#f3eef0;border:1px solid #2c2933;border-radius:10px;
        box-shadow:0 14px 40px rgba(0,0,0,.55),0 0 0 1px rgba(255,42,61,.12);font:13px/1.35 "Segoe UI",system-ui,sans-serif;padding:5px;min-width:190px;max-width:360px;overflow:hidden}
      .head{font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#9f959b;padding:5px 8px 4px}
      .row{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;background:transparent;border:0;color:inherit;font:inherit;text-align:left;
        padding:7px 8px;border-radius:7px;cursor:default}
      .row:hover,.row:focus{background:#241820;outline:none}
      .dot{width:8px;height:8px;border-radius:50%;background:#ff2a3d;flex:0 0 auto;box-shadow:0 0 8px rgba(255,42,61,.65)}
      .name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    `;
    menu = document.createElement('div');
    menu.className = 'menu';
    menu.style.display = 'none';
    root.appendChild(style);
    root.appendChild(menu);
    (document.documentElement || document.body).appendChild(host);

    host.addEventListener('mousedown', (e) => {
      // Keep focus in the page input while choosing a credential.
      const path = e.composedPath ? e.composedPath() : [];
      const row = path.find((n) => n && n.classList && n.classList.contains('row'));
      if (row) { e.preventDefault(); pick(Number(row.dataset.idx)); } else if (!path.includes(menu)) hide(); else e.preventDefault();
    });
  }

  function hide() { if (menu) menu.style.display = 'none'; }

  function place(anchor) {
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const width = Math.max(190, Math.min(360, Math.round(r.width) || 240));
    menu.style.display = 'block';
    menu.style.width = `${width}px`;
    menu.style.left = '0px'; menu.style.top = '0px';
    const mh = menu.offsetHeight || 120;
    let left = r.left;
    if (left + width > vw - 8) left = Math.max(8, vw - width - 8);
    let top = r.bottom + 4;
    if (top + mh > vh - 8) top = Math.max(8, r.top - mh - 4);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function render(items, anchor) {
    ensureHost();
    menu.textContent = '';
    const head = document.createElement('div');
    head.className = 'head';
    head.textContent = 'PELIX';
    menu.appendChild(head);
    items.slice(0, 8).forEach((item, idx) => {
      const row = document.createElement('button');
      row.type = 'button'; row.className = 'row'; row.dataset.idx = String(idx);
      const dot = document.createElement('span'); dot.className = 'dot';
      const name = document.createElement('span'); name.className = 'name';
      name.textContent = item.username || '—';
      row.appendChild(dot); row.appendChild(name);
      menu.appendChild(row);
    });
    place(anchor);
  }

  function pick(idx) {
    const item = cached.items[idx];
    if (!item) { hide(); return; }
    const user = current.user, pass = current.pass;
    if (user && visible(user)) fill(user, item.username || '');
    if (pass && visible(pass)) fill(pass, item.password || '');
    hide();
  }

  function fill(el, value) {
    try {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, value);
    } catch (_) { el.value = value; }
    try {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (_) {}
  }

  async function loadCreds() {
    if (Date.now() - cached.at < 15000) return cached;
    const res = await call('page.credentials', {});
    cached = { at: Date.now(), status: (res && res.status) || 'none', items: Array.isArray(res && res.items) ? res.items : [] };
    return cached;
  }

  async function maybeShow(anchor, user, pass) {
    current = { user, pass, anchor };
    if (!anchor || !pass || !visible(anchor)) { hide(); return; }
    const seq = ++pwdSeq;
    const data = await loadCreds();
    if (seq !== pwdSeq) return;
    if (data.status !== 'ok' || !data.items.length) { hide(); return; }
    if (!anchor.isConnected || (document.activeElement !== anchor && !anchor.contains(document.activeElement))) return;
    render(data.items, anchor);
  }
  let pwdSeq = 0;

  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (!t || t.tagName !== 'INPUT') return;
    if (passType(t)) maybeShow(t, findUsername(t), t);
    else if (usableText(t)) {
      const pass = linkedPassword(t);
      if (pass) maybeShow(t, t, pass);
    }
  }, true);

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); }, true);
  document.addEventListener('mousedown', (e) => {
    if (!menu || menu.style.display === 'none') return;
    const path = e.composedPath ? e.composedPath() : [];
    if (!path.includes(host)) hide();
  }, true);
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide, true);

  function capture() {
    try {
      const passes = visiblePasswords(document).filter((p) => p.value);
      if (!passes.length) return;
      const pass = passes[passes.length - 1];
      const user = findUsername(pass);
      if (!user || !user.value) return;
      const username = user.value.trim();
      if (!username || !pass.value) return;
      const key = `${location.origin}|${username}|${pass.value.length}|${pass.value.slice(0, 2)}`;
      const now = Date.now();
      if (lastSubmit.key === key && now - lastSubmit.at < 4000) return;
      lastSubmit = { key, at: now };
      call('page.passwordSubmit', { username, password: pass.value });
    } catch (_) {}
  }

  document.addEventListener('submit', () => { setTimeout(capture, 0); }, true);
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const btn = t.closest('button, input[type="submit"], input[type="button"], [role="button"]');
    if (btn) setTimeout(capture, 60);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT' && passType(e.target)) setTimeout(capture, 80);
  }, true);

  // Drop cached credentials and UI on SPA navigations (history API).
  window.addEventListener('popstate', () => { cached.at = 0; hide(); });
}
