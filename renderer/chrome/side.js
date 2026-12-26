/* PELIX — left column: vertical tab strip (when layout.tabPosition === 'left') and site sidebar. */
(function () {
  'use strict';
  const api = window.pelixChrome;
  const icon = (n, s) => window.PGIcons.get(n, s || 16);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const S = { state: null, dict: {}, lang: '', langLoading: false, dragId: null, dropId: null, dropAfter: false };
  const els = {
    side: $('side'), vtCol: $('vtCol'), vtWs: $('vtWs'), vtTabs: $('vtTabs'), btnMax: $('btnMax'),
    sb: $('sb'), sbList: $('sbList')
  };

  function call(method, payload) {
    if (!api) return Promise.resolve({ ok: false, error: 'no_bridge' });
    return api.call(method, payload || {}).catch((err) => ({ ok: false, error: String(err && err.message ? err.message : err) }));
  }
  function setDict(d) { if (d && d.dict) { S.dict = d.dict; S.lang = d.lang || 'ru'; document.documentElement.lang = S.lang; } }
  function t(key, vars) {
    let cur = S.dict;
    for (const p of String(key).split('.')) {
      if (cur === null || cur === undefined || typeof cur !== 'object') { cur = undefined; break; }
      cur = cur[p];
    }
    if (cur === undefined || cur === null) return String(key);
    if (typeof cur === 'string' && vars) return cur.replace(/\{(\w+)\}/g, (m, name) => (vars[name] !== undefined ? String(vars[name]) : m));
    if (typeof cur !== 'string') return String(key);
    return cur;
  }
  function displayUrl(url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'pelix:') return `pelix://${u.hostname}${u.pathname}`;
      return `${u.hostname}${(u.pathname === '/' ? '' : u.pathname) + u.search + u.hash}`;
    } catch (_) { return String(url || ''); }
  }
  function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; } }
  function fillIcons(root) { (root || document).querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.getAttribute('data-icon'), Number(el.getAttribute('data-size')) || 16); }); }
  function applyI18n(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.getAttribute('data-i18n')); });
    scope.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.getAttribute('data-i18n-title')); });
  }
  function activeTab() { const st = S.state; if (!st) return null; return (st.tabs || []).find((x) => x.id === st.activeTabId) || null; }

  function applyTheme(st) {
    const s = st.settings || {}, th = s.theme || {};
    const r = document.documentElement.style;
    const set = (k, v) => { if (v !== undefined && v !== null && v !== '') r.setProperty(k, v); };
    set('--accent', th.accent); set('--accent2', th.accent2); set('--bg', th.bg); set('--surface', th.surface);
    set('--surface2', th.surface2); set('--text', th.text); set('--muted', th.muted);
    if (th.radius !== undefined) set('--radius', `${Math.max(0, Number(th.radius) || 10)}px`);
    set('--border', `color-mix(in srgb, ${th.text || '#f3eef0'} 9%, transparent)`);
    const animOff = th.animations === 'off' || th.animations === 'reduced' || (s.modules && s.modules.animations === false);
    els.side.classList.toggle('anim-off', !!animOff);
    document.body.classList.toggle('tabstyle-square', th.tabStyle === 'square');
    document.body.classList.toggle('tabstyle-pill', th.tabStyle === 'pill');
    const m = st.metrics || {};
    const vtw = m.vertical ? (Number(m.vtW) || 0) : 0;
    const sbw = Number(m.sbW) || 0;
    els.side.style.setProperty('--vtw', `${vtw}px`);
    els.side.style.setProperty('--sbw', `${sbw}px`);
    els.vtCol.hidden = !(vtw > 0);
    els.sb.hidden = !(sbw > 0);
    if (window.PGCursors) window.PGCursors.apply(s, st.media && st.media.cursors, document);
  }

  // ── Vertical tabs ─────────────────────────────────────────────
  function tabTitle(tab) {
    if (tab.title) return tab.title;
    if (/^pelix:\/\/newtab/i.test(tab.url || '')) return t('nav.newtab');
    return displayUrl(tab.url) || t('tabs.untitled');
  }
  function groupChip(g, count) {
    return `<div class="tgroup" data-act="group" data-id="${esc(g.id)}" style="--gc:${esc(g.color || '#ff2a3d')}" title="${esc(t(g.collapsed ? 'groups.expand' : 'groups.collapse'))} · ${esc(g.name)}">
      <span class="gdot"></span><span class="gname">${esc(g.name)}</span><span class="gcount">${count}</span></div>`;
  }
  function tabHtml(tab, group) {
    const title = tabTitle(tab);
    const iconHtml = tab.favicon ? `<img src="${esc(tab.favicon)}" alt="" draggable="false">` : icon(tab.asleep ? 'moon' : 'globe', 14);
    let aux = '';
    if (tab.loading) aux = '<span class="spin"></span>';
    else if (tab.muted) aux = `<span class="aux" title="${esc(t('tabs.muted'))}">${icon('volumeOff', 13)}</span>`;
    else if (tab.audible) aux = `<span class="aux aud" title="${esc(t('tabs.audible'))}">${icon('volume', 13)}</span>`;
    else if (tab.asleep) aux = `<span class="aux" title="${esc(t('tabs.asleep'))}">${icon('moon', 13)}</span>`;
    const cls = ['tab'];
    if (tab.isActive) cls.push('active');
    if (tab.pinned) cls.push('pinned');
    if (tab.asleep) cls.push('asleep');
    if (group) cls.push('grouped');
    if (tab.id === S.dragId) cls.push('dragging');
    const grpBar = group && !tab.pinned ? `<span class="grp-bar" style="background:${esc(group.color || '#ff2a3d')}"></span>` : '';
    return `<div class="${cls.join(' ')}" data-act="tab" data-id="${esc(tab.id)}" draggable="true" title="${esc(title)}">
      ${grpBar}${tab.isPane && !tab.isActive ? '<span class="pane-dot"></span>' : ''}
      <span class="fav" data-fb="${tab.asleep ? 'moon' : 'globe'}">${iconHtml}</span>
      <span class="ttl">${esc(title)}</span>${aux}
      <button class="tclose" data-act="tab-close" data-id="${esc(tab.id)}" title="${esc(t('tabs.close'))}" tabindex="-1">${icon('x', 12)}</button>
    </div>`;
  }
  function renderVertical() {
    const st = S.state; if (!st) return;
    // Window maximize glyph
    els.btnMax.innerHTML = icon(st.app.isMaximized ? 'restoreWin' : 'maximize', 12);
    els.btnMax.title = t(st.app.isMaximized ? 'window.restore' : 'window.maximize');
    if (els.vtCol.hidden) return;
    const ws = st.workspaces || { activeId: 'default', list: [] };
    const list = ws.list || [];
    const activeId = list.some((w) => w.id === ws.activeId) ? ws.activeId : (list[0] ? list[0].id : '');
    els.vtWs.innerHTML = list.map((w) =>
      `<button class="ws-chip${w.id === activeId ? ' active' : ''}" data-act="ws" data-id="${esc(w.id)}" title="${esc(w.name)}">
        <span class="dot" style="background:${esc(w.color || 'var(--accent)')};color:${esc(w.color || 'var(--accent)')}"></span><span class="nm">${esc(w.name)}</span>
      </button>`).join('') + `<button class="ws-add" data-act="ws-add" title="${esc(t('workspaces.new'))}">${icon('plus', 14)}</button>`;
    const wsTabs = (st.tabs || []).filter((x) => x.workspaceId === activeId);
    const groups = (st.groups || []).filter((g) => !g.workspaceId || g.workspaceId === activeId);
    const gmap = new Map(groups.map((g) => [g.id, g]));
    const collapsed = new Set(groups.filter((g) => g.collapsed).map((g) => g.id));
    let html = ''; const done = new Set();
    for (const tab of wsTabs) {
      const g = tab.groupId ? gmap.get(tab.groupId) : null;
      if (g) {
        if (!done.has(g.id)) { done.add(g.id); html += groupChip(g, wsTabs.filter((x) => x.groupId === g.id).length); }
        if (collapsed.has(g.id)) continue;
      }
      html += tabHtml(tab, g);
    }
    els.vtTabs.innerHTML = (html || `<div class="vt-empty">${esc(t('tabs.empty'))}</div>`) +
      `<button class="vt-add" data-act="tab-new" title="${esc(t('tabs.newTabTitle'))}" aria-label="${esc(t('tabs.newTabTitle'))}">${icon('plus', 15)}</button>`;
  }

  function rectOf(el) { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; }

  // ── Site sidebar ──────────────────────────────────────────────
  function renderSidebar() {
    const st = S.state; if (!st) return;
    if (els.sb.hidden) return;
    const sites = (((st.settings || {}).layout || {}).sidebar || {}).sites || [];
    const curHost = hostOf(activeTab() ? activeTab().url : '');
    if (!sites.length) {
      els.sbList.innerHTML = `<div class="sb-empty">${esc(t('sidebar.empty'))}<br><button class="btn primary sm" data-act="sb-add" style="margin-top:10px">${icon('plus', 14)} ${esc(t('sidebar.add'))}</button></div>`;
      return;
    }
    els.sbList.innerHTML = sites.map((site) => {
      const h = hostOf(site.url);
      const active = !!(curHost && h && (curHost === h || curHost.endsWith(`.${h}`) || h.endsWith(`.${curHost}`)));
      const title = site.title || h || '?';
      const letter = String(title).trim().charAt(0).toUpperCase() || '?';
      const ic = /^data:image\//.test(site.icon || '') ? `<img src="${esc(site.icon)}" alt="" draggable="false">` : esc(letter);
      return `<button class="sb-site${active ? ' active' : ''}" data-act="sb-site" data-id="${esc(site.id)}" title="${esc(title)}\n${esc(site.url)}"><span class="sb-ic">${ic}</span><span class="sb-name">${esc(title)}</span></button>`;
    }).join('');
  }

  function renderAll() {
    if (!S.state) return;
    applyTheme(S.state);
    applyI18n();
    renderVertical();
    renderSidebar();
    fillIcons();
  }
  function applyState(st) {
    if (!st) return;
    S.state = st;
    if (window.PGSounds) window.PGSounds.configure(st.settings, st.game);
    const lang = st.settings && st.settings.language;
    if (lang && lang !== S.lang && !S.langLoading) {
      S.langLoading = true;
      call('i18n.dict', { lang }).then((d) => { S.langLoading = false; setDict(d); renderAll(); });
    }
    renderAll();
  }
  function onEvent(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'state' && msg.state) applyState(msg.state);
    else if (msg.type === 'sound') { if (window.PGSounds) window.PGSounds.play(msg.event); }
  }

  function bind() {
    els.side.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]'); if (!el || !els.side.contains(el)) return;
      const act = el.getAttribute('data-act'); const id = el.getAttribute('data-id') || '';
      if (window.PGSounds) window.PGSounds.play((act === 'tab' || act === 'tab-close' || act === 'tab-new' || act === 'win-new') ? 'tab' : 'click');
      switch (act) {
        case 'win': call('window', { cmd: el.getAttribute('data-cmd') }); break;
        case 'ws': call('tabs.action', { cmd: 'workspace.switch', id }); break;
        case 'ws-add': call('tabs.action', { cmd: 'workspace.new' }); break;
        case 'tab': if (!e.target.closest('[data-act="tab-close"]')) call('tabs.action', { cmd: 'activate', id }); break;
        case 'tab-close': e.stopPropagation(); call('tabs.action', { cmd: 'close', id }); break;
        case 'group': call('tabs.action', { cmd: 'group.toggle', id }); break;
        case 'tab-new': call('tabs.action', { cmd: 'new' }); break;
        case 'win-new': call('window', { cmd: 'newWindow' }); break;
        case 'win-menu': call('panel', { kind: 'windows', rect: rectOf(el) }); break;
        case 'sb-add': call('sidebar.add', {}); break;
        case 'sb-site': call('sidebar.open', e.ctrlKey ? { id, newTab: true } : { id }); break;
        default: break;
      }
    });
    els.side.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('[data-act]'); if (!el) return;
      const act = el.getAttribute('data-act'); const id = el.getAttribute('data-id') || '';
      let handled = true;
      if (act === 'tab') call('tabs.menu', { id, x: e.clientX, y: e.clientY });
      else if (act === 'group') call('tabs.groupMenu', { id, x: e.clientX, y: e.clientY });
      else if (act === 'ws') call('tabs.workspaceMenu', { id, x: e.clientX, y: e.clientY });
      else if (act === 'sb-site') call('sidebar.menu', { id, x: e.clientX, y: e.clientY });
      else handled = false;
      if (handled) e.preventDefault();
    });
    els.side.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const el = e.target.closest('[data-act]'); if (!el) return;
      const act = el.getAttribute('data-act'); const id = el.getAttribute('data-id') || '';
      if (act === 'tab') { e.preventDefault(); call('tabs.action', { cmd: 'close', id }); }
      else if (act === 'sb-site') { e.preventDefault(); call('sidebar.open', { id, newTab: true, background: true }); }
    });
    els.side.addEventListener('error', (e) => {
      const img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      const box = img.closest('[data-fb]');
      if (box) box.innerHTML = icon(box.getAttribute('data-fb') || 'globe', 14);
    }, true);

    // Vertical tab drag & drop reorder.
    els.vtTabs.addEventListener('dragstart', (e) => {
      const tab = e.target.closest('.tab'); if (!tab) { e.preventDefault(); return; }
      S.dragId = tab.getAttribute('data-id');
      try { e.dataTransfer.setData('text/plain', S.dragId); e.dataTransfer.effectAllowed = 'move'; } catch (_) {}
      tab.classList.add('dragging');
    });
    const clearDrop = () => { els.vtTabs.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after')); };
    els.vtTabs.addEventListener('dragover', (e) => {
      if (!S.dragId) return;
      const tab = e.target.closest('.tab'); if (!tab || tab.getAttribute('data-id') === S.dragId) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      const r = tab.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      if (S.dropId !== tab.getAttribute('data-id') || S.dropAfter !== after) { clearDrop(); S.dropId = tab.getAttribute('data-id'); S.dropAfter = after; tab.classList.add(after ? 'drop-after' : 'drop-before'); }
    });
    els.vtTabs.addEventListener('drop', (e) => {
      e.preventDefault();
      const target = e.target.closest('.tab');
      const dragId = S.dragId; const targetId = target ? target.getAttribute('data-id') : S.dropId;
      const after = target ? (e.clientY > target.getBoundingClientRect().top + target.getBoundingClientRect().height / 2) : S.dropAfter;
      clearDrop(); S.dragId = null; S.dropId = null;
      if (!dragId || !targetId || dragId === targetId || !S.state) return;
      const wsId = S.state.workspaces.activeId;
      const ids = (S.state.tabs || []).filter((x) => x.workspaceId === wsId).map((x) => x.id);
      if (!ids.includes(dragId) || !ids.includes(targetId)) return;
      const arr = ids.filter((x) => x !== dragId);
      arr.splice(arr.indexOf(targetId) + (after ? 1 : 0), 0, dragId);
      call('tabs.action', { cmd: 'reorder', ids: arr });
    });
    els.vtTabs.addEventListener('dragend', () => { clearDrop(); S.dragId = null; S.dropId = null; els.vtTabs.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging')); });
  }

  async function init() {
    fillIcons();
    bind();
    if (!api) return;
    api.onEvent(onEvent);
    const [d, st] = await Promise.all([call('i18n.dict', {}), call('state.get', {})]);
    setDict(d);
    if (st && st.state) applyState(st.state);
    fillIcons();
    call('ui.ready', {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
