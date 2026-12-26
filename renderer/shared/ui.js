/* PELIX — shared helpers for internal pages (sandboxed renderer, no Node APIs). */
(function () {
  'use strict';
  const api = window.pelix;
  const PG = {
    state: null, lang: 'ru', dict: {}, onState: null, onLang: null, private: false,
    call(method, payload) {
      if (!api) return Promise.resolve({ ok: false, error: 'no_bridge' });
      return api.call(method, payload || {}).catch((err) => ({ ok: false, error: String(err && err.message ? err.message : err) }));
    },
    onEvent(fn) { if (api) api.onEvent(fn); },
    icon(name, size) { return window.PGIcons.get(name, size); },
    esc(s) {
      return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    setDict(dict, lang) {
      PG.dict = dict && typeof dict === 'object' ? dict : {};
      PG.lang = lang || 'ru';
      document.documentElement.lang = PG.lang;
    },
    t(key, vars) {
      let cur = PG.dict;
      for (const p of String(key).split('.')) {
        if (cur === null || cur === undefined || typeof cur !== 'object') { cur = undefined; break; }
        cur = cur[p];
      }
      if (cur === undefined || cur === null) return String(key);
      // Section entries such as perf.max are objects ({ name, desc }); a bare lookup of perf.max means the short label.
      if (typeof cur === 'object' && !Array.isArray(cur) && typeof cur.name === 'string') cur = cur.name;
      if (typeof cur === 'string' && vars) return cur.replace(/\{(\w+)\}/g, (m, name) => (vars[name] !== undefined ? String(vars[name]) : m));
      return cur;
    },
    applyI18n(root) {
      const scope = root || document;
      scope.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = PG.t(el.getAttribute('data-i18n')); });
      scope.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = PG.t(el.getAttribute('data-i18n-title')); });
      scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = PG.t(el.getAttribute('data-i18n-placeholder')); });
      scope.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', PG.t(el.getAttribute('data-i18n-aria'))); });
    },
    /** Tiny hyperscript helper. `html` is reserved for trusted inline SVG strings produced by PG.icon(). */
    h(tag, props, ...kids) {
      const el = document.createElement(tag);
      if (props) {
        for (const [k, v] of Object.entries(props)) {
          if (v === undefined || v === null || v === false) continue;
          if (k === 'class') el.className = v;
          else if (k === 'text') el.textContent = v;
          else if (k === 'html') el.innerHTML = v;
          else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
          else if (k === 'dataset') Object.assign(el.dataset, v);
          else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
          else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden' || k === 'title' || k === 'type' || k === 'htmlFor') {
            try { el[k] = v; } catch (_) { el.setAttribute(k, v); }
          } else el.setAttribute(k, v === true ? '' : String(v));
        }
      }
      for (const kid of kids.flat(Infinity)) {
        if (kid === null || kid === undefined || kid === false) continue;
        el.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
      }
      return el;
    },
    hexToRgba(hex, a) {
      const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
      if (!m) return `rgba(255, 42, 61, ${a})`;
      let h = m[1];
      if (h.length === 3) h = h.split('').map((c) => c + c).join('');
      const n = parseInt(h, 16);
      return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
    },
    applyTheme(settings) {
      const th = (settings && settings.theme) || {};
      const r = document.documentElement.style;
      const set = (k, v) => { if (v !== undefined && v !== null && v !== '') r.setProperty(k, v); };
      set('--accent', th.accent); set('--accent2', th.accent2); set('--bg', th.bg); set('--surface', th.surface); set('--surface2', th.surface2);
      set('--text', th.text); set('--muted', th.muted);
      if (th.radius !== undefined) set('--radius', `${Number(th.radius) || 10}px`);
      const strength = typeof th.glowStrength === 'number' ? th.glowStrength : 0.55;
      set('--glow', `0 0 24px ${PG.hexToRgba(th.accent || '#ff2a3d', Math.max(0, Math.min(1, strength)) * 0.55)}`);
      const anim = th.animations || 'full';
      document.body.classList.toggle('no-anim', anim === 'off' || anim === 'reduced');
      const scale = Number(th.uiScale) || 1;
      document.body.style.zoom = String(Math.max(0.8, Math.min(1.5, scale)));
      // Custom cursor (applies to browser pages; the chrome bar keeps the system cursor).
      let cur = 'system';
      try {
        const p = settings && settings.personalization;
        if (p && p.cursor && p.cursor !== 'system') {
          const list = (settings && settings._cursors) || null;
          if (list) {
            const f = list.find((x) => x.file === p.cursor || x.name === p.cursor);
            if (f) cur = `url("${f.url}"), auto`;
          }
        }
      } catch (_) {}
      document.documentElement.style.cursor = cur === 'system' ? '' : '';
      if (cur !== 'system') document.documentElement.style.setProperty('--custom-cursor', cur); else document.documentElement.style.removeProperty('--custom-cursor');
      if (cur !== 'system') document.body.style.cursor = cur; else document.body.style.removeProperty('cursor');
    },
    formatBytes(n) {
      const v = Number(n) || 0;
      if (v < 1024) return `${v} B`;
      const units = ['KB', 'MB', 'GB', 'TB'];
      let x = v / 1024, i = 0;
      while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
      return `${x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)} ${units[i]}`;
    },
    formatSpeed(bps) { return `${PG.formatBytes(bps || 0)}/s`; },
    formatDate(ts, opts) {
      try { return new Intl.DateTimeFormat(PG.lang === 'en' ? 'en-GB' : 'ru-RU', opts || { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts)); }
      catch (_) { return new Date(ts).toLocaleString(); }
    },
    formatDuration(ms) {
      let s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
      const h = Math.floor(s / 3600); s -= h * 3600;
      const m = Math.floor(s / 60); s -= m * 60;
      return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
    },
    toast(text, kind) {
      let host = document.querySelector('.toast-host');
      if (!host) { host = document.createElement('div'); host.className = 'toast-host'; document.body.appendChild(host); }
      const el = document.createElement('div');
      el.className = `toast ${kind || ''}`;
      el.textContent = String(text || '');
      host.appendChild(el);
      setTimeout(() => { try { el.remove(); } catch (_) {} }, 4200);
    },
    debounce(fn, ms) {
      let t = null;
      return (...args) => { if (t) clearTimeout(t); t = setTimeout(() => { t = null; fn(...args); }, ms); };
    },
    uid(prefix) { return `${prefix || 'id'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; },
    async setting(path, value) { return PG.call('settings.set', { path, value }); },
    go(url, newTab) { return PG.call('open', { url, newTab: !!newTab }); },
    action(id, arg) { return PG.call('action', { id, arg }); },
    activeTab(state) {
      const s = state || PG.state;
      if (!s) return null;
      return (s.tabs || []).find((t) => t.id === s.activeTabId) || null;
    },
    mountHeader(active) {
      const host = document.getElementById('topbar');
      if (!host) return;
      const st = PG.state || {};
      const items = [
        ['newtab', 'pelix://newtab/', 'nav.newtab', 'plus'],
        ['settings', 'pelix://settings/', 'nav.settings', 'settings'],
        ['history', 'pelix://history/', 'nav.history', 'history'],
        ['downloads', 'pelix://downloads/', 'nav.downloads', 'download'],
        ['bookmarks', 'pelix://bookmarks/', 'nav.bookmarks', 'bookmark'],
        ['monitor', 'pelix://monitor/', 'nav.monitor', 'activity'],
        ['passwords', 'pelix://passwords/', 'nav.passwords', 'key']
      ];
      host.className = 'topbar';
      host.innerHTML = `<a class="brand" href="pelix://newtab/" title="PELIX"><img src="pelix://assets/brand/pelix-logo-compact.png" alt="PELIX"></a>
        <nav>${items.map(([id, href, key, ic]) => `<a href="${href}" class="${id === active ? 'active' : ''}" data-i18n-title="${key}">${PG.icon(ic, 15)}<span data-i18n="${key}"></span></a>`).join('')}</nav>
        <span class="spacer"></span>
        ${st.app && st.app.isPrivate ? `<span class="private-badge">${PG.icon('incognito', 14)}<span data-i18n="window.privateProfile"></span></span>` : ''}`;
      PG.applyI18n(host);
    },
    async init(opts = {}) {
      if (!api) { document.body.innerHTML = '<div class="empty">Bridge unavailable</div>'; return null; }
      const [d, st] = await Promise.all([PG.call('i18n.dict', {}), PG.call('state.get', {})]);
      PG.setDict(d.dict, d.lang);
      if (st && st.state) {
        PG.state = st.state;
        PG.private = !!(st.state.app && st.state.app.isPrivate);
        PG.applyTheme(st.state.settings);
      }
      document.title = `${PG.t(opts.titleKey || 'app.name')} — PELIX`;
      if (opts.header !== false) PG.mountHeader(opts.active || '');
      PG.applyI18n();
      PG.onEvent((msg) => {
        if (!msg || msg.type !== 'state' || !msg.state) return;
        const prevLang = PG.lang;
        PG.state = msg.state;
        PG.applyTheme(msg.state.settings);
        if (msg.state.settings.language && msg.state.settings.language !== prevLang) {
          PG.call('i18n.dict', { lang: msg.state.settings.language }).then((r) => {
            if (!r || !r.ok) return;
            PG.setDict(r.dict, r.lang);
            if (opts.header !== false) PG.mountHeader(opts.active || '');
            PG.applyI18n();
            if (typeof PG.onLang === 'function') PG.onLang();
          });
        }
        if (typeof PG.onState === 'function') PG.onState(msg.state);
      });
      return PG.state;
    },
    confirmDialog({ title, message, confirmLabel, cancelLabel, danger }) {
      return new Promise((resolve) => {
        const back = document.createElement('div');
        back.className = 'modal-back';
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.innerHTML = `<h3></h3><p></p><div class="actions"><button class="btn" data-a="0"></button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="1"></button></div>`;
        modal.querySelector('h3').textContent = title || PG.t('dialog.confirm');
        modal.querySelector('p').textContent = message || '';
        const [b0, b1] = modal.querySelectorAll('button');
        b0.textContent = cancelLabel || PG.t('dialog.cancel');
        b1.textContent = confirmLabel || PG.t('dialog.confirm');
        const done = (v) => { try { back.remove(); } catch (_) {} document.removeEventListener('keydown', onKey, true); resolve(v); };
        const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(false); } else if (e.key === 'Enter') { e.preventDefault(); done(true); } };
        b0.addEventListener('click', () => done(false));
        b1.addEventListener('click', () => done(true));
        back.addEventListener('mousedown', (e) => { if (e.target === back) done(false); });
        document.addEventListener('keydown', onKey, true);
        back.appendChild(modal);
        document.body.appendChild(back);
        b1.focus();
      });
    },
    parseQuery() {
      const out = {};
      try { for (const [k, v] of new URLSearchParams(location.search)) out[k] = v; } catch (_) {}
      return out;
    }
  };
  window.PG = PG;
  window.t = PG.t;
  window.icon = PG.icon;
})();
