/* PELIX — top chrome bar: title bar, tabs, toolbar, omnibox, bookmarks, music bar. */
(function () {
  'use strict';
  const api = window.pelixChrome;
  const icon = (n, s) => window.PGIcons.get(n, s || 16);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);

  const S = {
    state: null, dict: {}, lang: '', inited: false,
    focused: false, typed: false, sugItems: [], sugIndex: 0, sugSeq: 0,
    dragId: null, dropId: null, dropAfter: false,
    lastToastId: 0, compact: 0, lastHeight: 0, langLoading: false,
    tbEdit: false, tbSel: '', tbDragId: null, tbResizing: null, tbDropEl: null, tbDropAfter: false
  };

  const els = {
    app: $('app'), wsList: $('wsList'), wsAdd: $('wsAdd'), flagPrivate: $('flagPrivate'), flagGame: $('flagGame'),
    btnMax: $('btnMax'), tabbar: $('tabbar'), strip: $('tabstrip'), tabNew: $('tabNew'), winNew: $('winNew'), winNewMenu: $('winNewMenu'), winNewWrap: $('winNewWrap'), toolbar: $('toolbar'),
    tbLeft: $('tbLeft'), tbEditBar: $('tbEditBar'),
    btnBack: $('btnBack'), btnFwd: $('btnFwd'), btnReload: $('btnReload'), btnHome: $('btnHome'),
    omnibox: $('omnibox'), siteBtn: $('siteBtn'), omni: $('omni'), starBtn: $('starBtn'), tbActions: $('tbActions'),
    bmBar: $('bmBar'), musicBar: $('musicBar'), mArt: $('mArt'), mMeta: $('mMeta'), mTitle: $('mTitle'), mArtist: $('mArtist'),
    mSvc: $('mSvc'), mPrev: $('mPrev'), mPlay: $('mPlay'), mNext: $('mNext'), mVolWrap: $('mVolWrap'), mVolIcon: $('mVolIcon'), mVol: $('mVol'),
    toasts: $('toasts')
  };

  // ── Helpers ───────────────────────────────────────────────────
  function call(method, payload) {
    if (!api) return Promise.resolve({ ok: false, error: 'no_bridge' });
    return api.call(method, payload || {}).catch((err) => ({ ok: false, error: String(err && err.message ? err.message : err) }));
  }
  function setDict(d) {
    if (!d || !d.dict) return;
    S.dict = d.dict; S.lang = d.lang || 'ru';
    document.documentElement.lang = S.lang;
  }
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
      if (u.protocol === 'pelix:') return `pelix://${u.hostname}${u.pathname === '/' ? '/' : u.pathname}`;
      const p = (u.pathname === '/' ? '' : u.pathname) + u.search + u.hash;
      return `${u.hostname}${p}`;
    } catch (_) { return String(url || ''); }
  }
  function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; } }
  function fillIcons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach((el) => {
      el.innerHTML = icon(el.getAttribute('data-icon'), Number(el.getAttribute('data-size')) || 16);
    });
  }
  function applyI18n(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.getAttribute('data-i18n')); });
    scope.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.getAttribute('data-i18n-title')); });
    scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.getAttribute('data-i18n-placeholder')); });
    scope.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria'))); });
  }
  function activeTab() {
    const st = S.state; if (!st) return null;
    return (st.tabs || []).find((x) => x.id === st.activeTabId) || null;
  }

  // ── Theme ─────────────────────────────────────────────────────
  function applyTheme(st) {
    const s = st.settings || {}, th = s.theme || {};
    const r = document.documentElement.style;
    const set = (k, v) => { if (v !== undefined && v !== null && v !== '') r.setProperty(k, v); };
    set('--accent', th.accent); set('--accent2', th.accent2); set('--bg', th.bg); set('--surface', th.surface);
    set('--surface2', th.surface2); set('--text', th.text); set('--muted', th.muted);
    if (th.radius !== undefined) set('--radius', `${Math.max(0, Number(th.radius) || 10)}px`);
    const op = typeof th.opacity === 'number' ? Math.max(0.55, Math.min(1, th.opacity)) : 0.94;
    r.setProperty('--chrome-alpha', String(op));
    const animOff = th.animations === 'off' || th.animations === 'reduced' || (s.modules && s.modules.animations === false);
    els.app.classList.toggle('density-compact', th.density === 'compact');
    els.app.classList.toggle('tabstyle-square', th.tabStyle === 'square');
    els.app.classList.toggle('tabstyle-pill', th.tabStyle === 'pill');
    els.app.classList.toggle('anim-off', !!animOff);
    els.app.classList.toggle('no-blur', th.blur === false);
    const m = st.metrics || {};
    els.app.classList.toggle('vertical', !!m.vertical);
    els.app.classList.toggle('full', !!m.full);
    const scale = Math.max(0.85, Math.min(1.25, Number(th.uiScale) || 1));
    els.app.style.zoom = scale === 1 ? '' : String(scale);
    if (window.PGCursors) window.PGCursors.apply(s, st.media && st.media.cursors, document);
  }

  // ── Workspaces ────────────────────────────────────────────────
  function renderWorkspaces() {
    const st = S.state; const ws = st.workspaces || { activeId: 'default', list: [] };
    const list = ws.list || [];
    const activeId = list.some((w) => w.id === ws.activeId) ? ws.activeId : (list[0] ? list[0].id : '');
    els.wsList.innerHTML = list.map((w) =>
      `<button class="ws-chip${w.id === activeId ? ' active' : ''}" data-act="ws" data-id="${esc(w.id)}" title="${esc(w.name)}" style="max-width:${w.id === activeId ? 160 : 120}px">
        <span class="dot" style="background:${esc(w.color || 'var(--accent)')};color:${esc(w.color || 'var(--accent)')}"></span><span class="nm">${esc(w.name)}</span>
      </button>`).join('');
    els.wsAdd.title = t('workspaces.new');
  }

  // ── Tabs ──────────────────────────────────────────────────────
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
    let iconHtml;
    if (tab.favicon) iconHtml = `<img src="${esc(tab.favicon)}" alt="" draggable="false">`;
    else iconHtml = icon(tab.asleep ? 'moon' : (tab.isInternal ? 'globe' : 'globe'), 14);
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
    const style = group && !tab.pinned ? ` style="--gc:${esc(group.color || '#ff2a3d')}"` : '';
    const grpBar = group && !tab.pinned ? `<span class="grp-bar" style="background:${esc(group.color || '#ff2a3d')}"></span>` : '';
    return `<div class="${cls.join(' ')}" data-act="tab" data-id="${esc(tab.id)}" draggable="true" title="${esc(title)}"${style}>
      ${grpBar}${tab.isPane && !tab.isActive ? '<span class="pane-dot"></span>' : ''}
      <span class="fav" data-fb="${tab.asleep ? 'moon' : 'globe'}">${iconHtml}</span>
      <span class="ttl">${esc(title)}</span>${aux}
      <button class="tclose" data-act="tab-close" data-id="${esc(tab.id)}" title="${esc(t('tabs.close'))}" tabindex="-1">${icon('x', 12)}</button>
    </div>`;
  }
  function renderTabs() {
    const st = S.state; if (!st || !st.workspaces) return;
    const wsId = st.workspaces.activeId;
    const wsTabs = (st.tabs || []).filter((x) => x.workspaceId === wsId);
    const groups = (st.groups || []).filter((g) => !g.workspaceId || g.workspaceId === wsId);
    const gmap = new Map(groups.map((g) => [g.id, g]));
    const collapsed = new Set(groups.filter((g) => g.collapsed).map((g) => g.id));
    let html = '';
    const done = new Set();
    for (const tab of wsTabs) {
      const g = tab.groupId ? gmap.get(tab.groupId) : null;
      if (g) {
        if (!done.has(g.id)) { done.add(g.id); html += groupChip(g, wsTabs.filter((x) => x.groupId === g.id).length); }
        if (collapsed.has(g.id)) continue;
      }
      html += tabHtml(tab, g);
    }
    els.strip.innerHTML = html;
  }

  // ── Toolbar ───────────────────────────────────────────────────
  // Button registry, zones, defaults and size clamping come from the shared toolbar model
  // (renderer/shared/toolbar-model.js) so the chrome bar and the settings editor always agree.
  const TB = {
    sidebar: { icon: 'sidebar', key: 'toolbar.sidebar', optional: true, action: 'toggleSidebar', active: (s) => !!(s.settings.layout.sidebar && s.settings.layout.sidebar.visible) },
    music: { icon: 'music', key: 'toolbar.music', action: 'musicBar', active: (s) => !!s.settings.layout.musicBar },
    game: { icon: 'game', key: 'toolbar.game', game: true },
    screenshot: { icon: 'camera', key: 'toolbar.screenshot', optional: true, action: 'screenshot' },
    downloads: { icon: 'download', key: 'toolbar.downloads', panel: 'downloads', badge: (s) => (s.downloadsSummary && s.downloadsSummary.active) || 0 },
    extensions: { icon: 'puzzle', key: 'toolbar.extensions', panel: 'extensions', badge: (s) => s.extensionsCount || 0 },
    monitor: { icon: 'activity', key: 'toolbar.monitor', optional: true, action: 'monitor' },
    menu: { icon: 'menu', key: 'toolbar.menu', panel: 'mainMenu' },
    history: { icon: 'history', key: 'toolbar.history', optional: true, action: 'history' },
    bookmarks: { icon: 'bookmark', key: 'toolbar.bookmarks', optional: true, action: 'bookmarksManager' },
    passwords: { icon: 'key', key: 'toolbar.passwords', optional: true, action: 'passwords' },
    translate: { icon: 'translate', key: 'toolbar.translate', optional: true, action: 'translatePage' },
    split: { icon: 'layers', key: 'toolbar.split', optional: true, action: 'splitView' },
    perf: { icon: 'cpu', key: 'toolbar.perf', perf: true }
  };
  const TM = window.PGToolbar;
  const LEFT_BTN = { back: 'btnBack', forward: 'btnFwd', reload: 'btnReload', home: 'btnHome' };

  function baseTbHeight() {
    const th = (S.state && S.state.settings && S.state.settings.theme) || {};
    return th.density === 'compact' ? 36 : 42;
  }
  function tbLayout() { return TM.normalize((S.state && S.state.settings && S.state.settings.layout) || {}); }
  function tbName(id) { return t(TM.keyFor(id)); }
  function setLocalTbLayout(lay) {
    const st = S.state; if (!st) return;
    if (!st.settings) st.settings = {};
    if (!st.settings.layout) st.settings.layout = {};
    st.settings.layout.toolbarLeft = lay.left.slice();
    st.settings.layout.toolbarItems = lay.right.slice();
    st.settings.layout.toolbarSizes = Object.assign({}, lay.sizes);
    st.settings.layout.toolbarSize = lay.size;
    st.settings.layout.toolbarLayoutVersion = TM.LAYOUT_VERSION;
  }
  function saveTbLayout(patch) {
    return call('toolbar.layout', patch || {}).then((res) => {
      if (res && res.ok && res.layout) { setLocalTbLayout(res.layout); refreshTb(); return res.layout; }
      if (S.state) { renderToolbar(); renderTbEditBar(); }
      return null;
    });
  }
  function refreshTb() { if (!S.state) return; renderToolbar(); renderTbEditBar(); reportHeight(); }
  function tbIconName(id) {
    if (id === 'reload') { const tab = activeTab(); return tab && tab.loading ? 'stop' : 'reload'; }
    return (TB[id] && TB[id].icon) || TM.ICON[id] || 'circle';
  }
  function tbEditBits(id) {
    if (!S.tbEdit) return '';
    const hideTitle = esc(t('toolbar.editHide'));
    return `<span class="tbe-x" data-tbe="hide" data-tb-id="${esc(id)}" title="${hideTitle}" aria-label="${hideTitle}">${icon('x', 9)}</span><span class="tbe-grip" data-tbe="resize" title="${esc(t('toolbar.editResize'))}"></span>`;
  }

  function renderToolbar() {
    const st = S.state; if (!st || !st.settings) return;
    const lay = TM.normalize(st.settings.layout || {});
    if (S.tbSel && TM.isHidden(lay, S.tbSel)) S.tbSel = '';
    const overlayKind = st.overlayOpen ? st.overlayOpen.kind : '';
    let maxSize = 0;

    // Left zone: the static nav buttons are reordered, hidden and sized via DOM state.
    // Hidden ones are parked out of the flex row; visible ones are re-appended in layout order.
    const lset = new Set(lay.left);
    for (const id of TM.LEFT) {
      if (lset.has(id)) continue;
      const el = els[LEFT_BTN[id]]; if (!el) continue;
      el.hidden = true; el.style.display = 'none';
      el.classList.remove('editing', 'sel');
      el.setAttribute('draggable', 'false');
    }
    for (const id of lay.left) {
      const el = els[LEFT_BTN[id]]; if (!el) continue;
      els.tbLeft.appendChild(el);
      el.hidden = false; el.style.display = '';
      el.classList.toggle('editing', !!S.tbEdit);
      const size = TM.sizeOf(lay, id);
      if (size > maxSize) maxSize = size;
      el.style.width = `${size}px`; el.style.height = `${size}px`; el.style.borderRadius = `${Math.round(size * 0.31)}px`;
      el.removeAttribute('data-icon'); el.removeAttribute('data-size');
      el.innerHTML = icon(tbIconName(id), Math.round(size * 0.53)) + tbEditBits(id);
      el.classList.toggle('sel', !!S.tbEdit && S.tbSel === id);
      el.setAttribute('draggable', S.tbEdit ? 'true' : 'false');
      if (S.tbEdit) { el.classList.remove('disabled'); el.removeAttribute('disabled'); }
    }

    // Right zone: rendered in the configured order; every item (including the performance chip) is customizable.
    let html = '';
    for (const id of lay.right) {
      const def = TB[id]; if (!def) continue;
      const size = TM.sizeOf(lay, id);
      if (size > maxSize) maxSize = size;
      let cls = def.perf ? 'perf-chip' : 'tbtn';
      let style = '';
      let inner = '';
      let title = t(def.key);
      if (def.perf) {
        const p = st.perf || {}; const pid = p.activeProfile || 'normal';
        const f = size / 32;
        if (pid === 'max') cls += ' max';
        if (S.compact >= 1) cls += ' slim';
        style = `height:${Math.round(26 * f)}px;font-size:${(11.5 * f).toFixed(1)}px;padding:0 ${Math.round(10 * f)}px;border-radius:${Math.round(13 * f)}px;gap:${Math.max(2, Math.round(5 * f))}px`;
        title = t('toolbar.perfChip', { profile: t(`perf.${pid}`), profileName: (st.profile && st.profile.name) || '' });
        inner = `${icon('cpu', Math.round(14 * f))}<span>${esc(t(`perf.${pid}`))}</span>`;
      } else {
        if (def.optional) cls += ' optional';
        // Keep the old adaptive hiding in narrow windows so the bar never overflows.
        if (id === 'music' && S.compact >= 3) cls += ' hide-l3';
        if (def.optional && S.compact >= 2) cls += ' hide-l2';
        style = `width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.31)}px`;
        inner = icon(tbIconName(id), Math.round(size * 0.53));
        if (def.game) {
          const g = st.game; const on = !!(g && g.active);
          if (on) cls += ' game-on';
          title = on ? t('toolbar.gameActive') : t('toolbar.game');
        }
        if (def.badge) {
          const n = def.badge(st);
          if (n > 0) inner += `<span class="bdg">${n > 99 ? '99+' : n}</span>`;
        }
        if (def.panel === 'downloads' && overlayKind === 'downloads') cls += ' active';
        if (def.panel === 'extensions' && overlayKind === 'extensions') cls += ' active';
        if (def.panel === 'mainMenu' && overlayKind === 'menu') cls += ' active';
        if (def.action && def.active && def.active(st)) cls += ' active';
      }
      if (def.perf) cls += ' tbe-item';
      else if (S.tbEdit) cls += ' tbe-item';
      if (S.tbEdit && S.tbSel === id) cls += ' sel';
      const actAttr = def.perf ? 'data-act="perf"' : `data-act="tb" data-id="${esc(id)}"`;
      html += `<button class="${cls}" ${actAttr} data-tb="${esc(id)}" draggable="${S.tbEdit ? 'true' : 'false'}" title="${esc(title)}" style="${style}">${inner}${tbEditBits(id)}</button>`;
    }
    els.tbActions.innerHTML = html;

    // Adaptive toolbar height: tall enough for the largest visible button.
    els.toolbar.style.height = `${Math.max(baseTbHeight(), maxSize + 10)}px`;
    els.toolbar.classList.toggle('tb-editing', !!S.tbEdit);
    els.app.classList.toggle('tb-editing', !!S.tbEdit);
  }

  function renderTbEditBar() {
    const bar = els.tbEditBar; if (!bar) return;
    bar.hidden = !S.tbEdit;
    if (!S.tbEdit || !S.state) { bar.innerHTML = ''; return; }
    const lay = tbLayout();
    const hidden = TM.ALL.filter((id) => TM.isHidden(lay, id));
    let html = `<span class="tbe-title">${icon('layout', 14)}<b>${esc(t('toolbar.editTitle'))}</b></span><span class="tbe-hint">${esc(t('toolbar.editHint'))}</span><span class="tbe-spacer"></span>`;
    if (S.tbSel && !TM.isHidden(lay, S.tbSel)) {
      const n = TM.sizeOf(lay, S.tbSel);
      html += `<span class="tbe-selinfo">${esc(t('toolbar.editSelected', { name: tbName(S.tbSel), n }))}</span>`
        + `<button class="tbe-btn" type="button" data-tbe="size-dec" title="${esc(t('settings.tbxSize'))}">−</button>`
        + `<button class="tbe-btn" type="button" data-tbe="size-inc" title="${esc(t('settings.tbxSize'))}">+</button>`
        + `<button class="tbe-btn" type="button" data-tbe="hide-sel" title="${esc(t('toolbar.editHide'))}">${icon('x', 12)}</button><span class="tbe-sep"></span>`;
    }
    if (hidden.length) {
      html += `<span class="tbe-hidden-label">${esc(t('toolbar.editHidden'))}</span>`;
      for (const id of hidden) html += `<button class="tbe-add" type="button" data-tbe="add" data-tb-id="${esc(id)}" title="${esc(t('toolbar.add'))}">${icon(TM.ICON[id] || 'plus', 13)}<span>${esc(tbName(id))}</span></button>`;
      html += '<span class="tbe-sep"></span>';
    }
    html += `<button class="tbe-btn" type="button" data-tbe="reset" title="${esc(t('toolbar.editResetTitle'))}">${icon('refresh', 12)}<span>${esc(t('toolbar.editReset'))}</span></button>`
      + `<button class="tbe-btn primary" type="button" data-tbe="done">${icon('check', 12)}<span>${esc(t('toolbar.editDone'))}</span></button>`;
    bar.innerHTML = html;
  }

  function setTbEdit(on) {
    const next = !!on;
    if (S.tbEdit === next) { if (next) refreshTb(); return; }
    S.tbEdit = next;
    if (!next) { S.tbSel = ''; S.tbDragId = null; S.tbResizing = null; S.tbDropEl = null; }
    refreshTb();
  }

  function tbCommit(patch) {
    return saveTbLayout(patch).then((lay) => { if (!lay && S.state) renderAll(); return lay; });
  }
  function tbHideItem(id) {
    const lay = tbLayout();
    const left = lay.left.filter((x) => x !== id), right = lay.right.filter((x) => x !== id);
    if (S.tbSel === id) S.tbSel = '';
    setLocalTbLayout({ left, right, sizes: lay.sizes, size: lay.size });
    refreshTb();
    tbCommit({ left, right });
  }
  function tbAddItem(id) {
    const lay = tbLayout();
    if (!TM.isHidden(lay, id)) return;
    const left = lay.left.slice(), right = lay.right.slice();
    if (TM.zoneOf(id) === 'left') left.push(id); else right.push(id);
    setLocalTbLayout({ left, right, sizes: lay.sizes, size: lay.size });
    S.tbSel = id;
    refreshTb();
    tbCommit({ left, right });
  }
  function tbSetSize(id, size, commit) {
    const lay = tbLayout();
    const sizes = Object.assign({}, lay.sizes);
    const clamped = TM.clampSize(size);
    if (clamped === lay.size) delete sizes[id]; else sizes[id] = clamped;
    setLocalTbLayout({ left: lay.left, right: lay.right, sizes, size: lay.size });
    refreshTb();
    if (commit) tbCommit({ sizes });
  }
  function tbReset() { S.tbSel = ''; S.tbDragId = null; tbCommit({ reset: true }); }

  function tbStartResize(e, id) {
    if (!S.tbEdit) return;
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX, startY = e.clientY;
    const startSize = TM.sizeOf(tbLayout(), id);
    let curSize = startSize, moved = false, raf = 0;
    const move = (ev) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      const d = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
      const next = TM.clampSize(startSize + d);
      if (next === curSize) return;
      curSize = next; moved = true;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; tbSetSize(id, curSize, false); });
    };
    const up = () => {
      window.removeEventListener('mousemove', move, true);
      window.removeEventListener('mouseup', up, true);
      if (raf) cancelAnimationFrame(raf);
      S.tbResizing = null;
      if (moved) tbSetSize(id, curSize, true);
      else { S.tbSel = id; refreshTb(); }
    };
    S.tbResizing = { id };
    window.addEventListener('mousemove', move, true);
    window.addEventListener('mouseup', up, true);
  }

  function tbDropTarget(e) {
    const dragId = S.tbDragId; if (!dragId) return null;
    const btn = e.target && e.target.closest ? e.target.closest('[data-tb]') : null;
    let zone = '';
    if (btn && els.toolbar.contains(btn)) zone = TM.zoneOf(btn.getAttribute('data-tb'));
    if (!zone) {
      const r = els.omnibox.getBoundingClientRect();
      if (!r.width) return null;
      zone = e.clientX < r.left + r.width / 2 ? 'left' : 'right';
    }
    const container = zone === 'left' ? els.tbLeft : els.tbActions;
    // Hidden left-zone buttons stay parked in the DOM; they must not count as drop targets.
    const list = Array.from(container.querySelectorAll('[data-tb]')).filter((el) => !el.hidden && el.getAttribute('data-tb') !== dragId);
    let index = list.length; let beforeEl = null;
    for (let i = 0; i < list.length; i++) {
      const r = list[i].getBoundingClientRect();
      if (e.clientX < r.left + r.width / 2) { index = i; beforeEl = list[i]; break; }
    }
    return { zone, index, beforeEl };
  }
  function tbMoveTo(dragId, zone, index) {
    const lay = tbLayout();
    const left = lay.left.filter((x) => x !== dragId), right = lay.right.filter((x) => x !== dragId);
    const target = zone === 'left' ? left : right;
    target.splice(Math.max(0, Math.min(target.length, index)), 0, dragId);
    setLocalTbLayout({ left, right, sizes: lay.sizes, size: lay.size });
    S.tbSel = dragId;
    refreshTb();
    tbCommit({ left, right });
  }
  function clearTbDrop() {
    els.toolbar.querySelectorAll('.drop-before,.drop-after,.tb-dragging').forEach((x) => x.classList.remove('drop-before', 'drop-after', 'tb-dragging'));
    S.tbDropEl = null; S.tbDropAfter = false;
  }
  function bindToolbarDnD() {
    els.toolbar.addEventListener('dragstart', (e) => {
      if (!S.tbEdit || S.tbResizing) { return; }
      const el = e.target.closest && e.target.closest('[data-tb]'); if (!el) return;
      const id = el.getAttribute('data-tb');
      S.tbDragId = id; S.tbSel = id;
      try { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; } catch (_) {}
      el.classList.add('tb-dragging');
    });
    els.toolbar.addEventListener('dragover', (e) => {
      if (!S.tbEdit || !S.tbDragId) return;
      const tgt = tbDropTarget(e); if (!tgt) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      const list = Array.from((tgt.zone === 'left' ? els.tbLeft : els.tbActions).querySelectorAll('[data-tb]')).filter((x) => !x.hidden && x.getAttribute('data-tb') !== S.tbDragId);
      const markEl = tgt.beforeEl || list[list.length - 1] || null;
      const after = !tgt.beforeEl;
      if (markEl) {
        if (S.tbDropEl !== markEl || S.tbDropAfter !== after) {
          els.toolbar.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
          S.tbDropEl = markEl; S.tbDropAfter = after;
          markEl.classList.add(after ? 'drop-after' : 'drop-before');
        }
      } else {
        els.toolbar.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
        S.tbDropEl = null;
      }
    });
    els.toolbar.addEventListener('drop', (e) => {
      if (!S.tbEdit || !S.tbDragId) return;
      e.preventDefault();
      const tgt = tbDropTarget(e); const dragId = S.tbDragId;
      S.tbDragId = null; clearTbDrop();
      if (!tgt) { refreshTb(); return; }
      tbMoveTo(dragId, tgt.zone, tgt.index);
    });
    els.toolbar.addEventListener('dragend', () => { if (!S.tbEdit) return; S.tbDragId = null; clearTbDrop(); refreshTb(); });
    els.toolbar.addEventListener('mousedown', (e) => {
      const grip = e.target.closest && e.target.closest('[data-tbe="resize"]'); if (!grip || !S.tbEdit) return;
      const host = grip.closest('[data-tb]'); if (!host) return;
      tbStartResize(e, host.getAttribute('data-tb'));
    });
  }
  function tbEditAction(act, el) {
    if (act === 'done') { setTbEdit(false); return; }
    if (act === 'reset') { tbReset(); return; }
    if (act === 'add') { tbAddItem(el.getAttribute('data-tb-id')); return; }
    if (act === 'hide') { const host = el.closest('[data-tb]'); if (host) tbHideItem(host.getAttribute('data-tb')); return; }
    if (act === 'resize') return;
    if (act === 'size-dec' || act === 'size-inc') {
      if (!S.tbSel) return;
      tbSetSize(S.tbSel, TM.sizeOf(tbLayout(), S.tbSel) + (act === 'size-inc' ? 1 : -1), true); return;
    }
    if (act === 'hide-sel') { if (S.tbSel) tbHideItem(S.tbSel); }
  }

  function renderNav() {
    const tab = activeTab(); const st = S.state;
    if (!tab) { els.btnBack.classList.add('disabled'); els.btnFwd.classList.add('disabled'); return; }
    els.btnBack.classList.toggle('disabled', !tab.canGoBack);
    els.btnFwd.classList.toggle('disabled', !tab.canGoForward);
    const loading = !!tab.loading;
    els.btnReload.innerHTML = icon(loading ? 'stop' : 'reload', 16);
    els.btnReload.title = loading ? t('toolbar.stop') : t('toolbar.reload');
    // Bookmark star
    const bm = (st.bookmarks || []).find((b) => b.url === tab.url);
    els.starBtn.innerHTML = icon(bm ? 'starFill' : 'star', 16);
    els.starBtn.classList.toggle('on', !!bm);
    els.starBtn.title = t(bm ? 'toolbar.bookmarkRemove' : 'toolbar.bookmark');
    // Site protection button
    const stats = st.stats || {};
    let sIcon = 'globe', sCls = 'site-btn plain', sTitle = '', cnt = '';
    if (stats.siteHost) {
      if (!stats.adblockEnabled) { sIcon = 'shieldOff'; sCls = 'site-btn'; sTitle = t('shield.disabledGlobally'); }
      else if (stats.siteWhitelisted) { sIcon = 'shieldOff'; sCls = 'site-btn'; sTitle = t('shield.whitelisted', { host: stats.siteHost }); }
      else { sIcon = 'shield'; sCls = 'site-btn on'; sTitle = t('shield.siteBlocked', { count: stats.siteBlocked || 0, host: stats.siteHost }); if (stats.siteBlocked > 0) cnt = `<span class="cnt">${stats.siteBlocked > 999 ? '999+' : stats.siteBlocked}</span>`; }
      if (/^https:/i.test(tab.url || '')) sCls += ' secure';
    } else {
      sTitle = t('shield.noSite');
    }
    els.siteBtn.className = sCls;
    els.siteBtn.innerHTML = `${icon(sIcon, 16)}${cnt}`;
    els.siteBtn.title = sTitle;
    els.siteBtn.dataset.host = stats.siteHost || '';
    // Browser window maximize button
    els.btnMax.innerHTML = icon(st.app.isMaximized ? 'restoreWin' : 'maximize', 13);
    els.btnMax.title = t(st.app.isMaximized ? 'window.restore' : 'window.maximize');
    // Title bar flags
    els.flagPrivate.hidden = !st.app.isPrivate;
    const g = st.game;
    const gameOn = !!(g && g.active);
    els.flagGame.hidden = !gameOn;
    if (gameOn) els.flagGame.innerHTML = `${icon('game', 12)}<span>${esc(t('game.activeBadge', { profile: t(`perf.${(p => (p && p.id) || 'max')(g.currentProfile)}`) }))}</span>`;
    els.app.classList.toggle('game-active', gameOn);
  }

  // ── Omnibox ───────────────────────────────────────────────────
  let omniRectTimer = null;
  function reportOmniRect() {
    const r = els.omnibox.getBoundingClientRect();
    call('ui.omniboxRect', { rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } });
  }
  function syncOmni() {
    const tab = activeTab();
    if (!tab || S.focused) return;
    const v = displayUrl(tab.url);
    if (els.omni.value !== v) els.omni.value = v;
    S.typed = false;
  }
  function onOmniInput() {
    S.typed = true;
    const seq = ++S.sugSeq;
    call('omnibox.input', { input: els.omni.value }).then((res) => {
      if (seq !== S.sugSeq) return;
      S.sugItems = (res && Array.isArray(res.items)) ? res.items : [];
      S.sugIndex = 0;
    });
  }
  function closeSuggestions() {
    S.sugItems = []; S.sugIndex = 0; S.sugSeq++;
    call('omnibox.close', {});
  }
  function highlight(delta) {
    const n = S.sugItems.length; if (!n) return;
    S.sugIndex = (S.sugIndex + delta + n) % n;
    call('omnibox.highlight', { index: S.sugIndex });
  }
  function commitOmni() {
    const v = els.omni.value;
    S.typed = false;
    call('omnibox.commit', { input: v });
    els.omni.blur();
  }
  function pickActive() {
    if (S.sugItems.length && S.sugIndex >= 0 && S.sugIndex < S.sugItems.length) {
      const idx = S.sugIndex; S.sugItems = []; S.sugSeq++; S.typed = false;
      call('overlay.command', { cmd: 'suggest:pick', index: idx });
      els.omni.blur();
    } else commitOmni();
  }

  function bindOmni() {
    els.omni.addEventListener('focus', () => {
      S.focused = true; els.omnibox.classList.add('focus'); reportOmniRect();
      setTimeout(() => { try { els.omni.select(); } catch (_) {} }, 0);
    });
    els.omni.addEventListener('blur', () => {
      S.focused = false; els.omnibox.classList.remove('focus');
      setTimeout(() => {
        if (document.activeElement === els.omni) return;
        if (!document.hasFocus()) return; // focus went to the overlay (suggestion click) — keep it open
        if (S.sugItems.length && S.typed) { closeSuggestions(); }
        S.typed = false;
        if (S.state) syncOmni();
      }, 180);
    });
    els.omni.addEventListener('input', onOmniInput);
    els.omni.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.altKey) return;
        pickActive();
      } else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        closeSuggestions(); call('ui.dismissTransient', {});
        S.typed = false; els.omni.blur();
        if (S.state) { S.focused = false; syncOmni(); }
      } else if (e.key === 'ArrowDown') {
        if (S.sugItems.length) { e.preventDefault(); highlight(1); }
      } else if (e.key === 'ArrowUp') {
        if (S.sugItems.length) { e.preventDefault(); highlight(-1); }
      }
    });
  }

  // ── Bookmarks bar ─────────────────────────────────────────────
  function renderBookmarks() {
    const st = S.state; const show = !!(st.settings.layout && st.settings.layout.bookmarksBar);
    els.bmBar.hidden = !show;
    if (!show) return;
    const items = st.bookmarks || [];
    if (!items.length) { els.bmBar.innerHTML = `<span class="bm-empty">${esc(t('bookmarks.barEmpty'))}</span>`; return; }
    els.bmBar.innerHTML = items.map((b) => {
      const ic = b.favicon ? `<img src="${esc(b.favicon)}" alt="" draggable="false">` : icon('globe', 13);
      return `<button class="bm" data-act="bm" data-id="${esc(b.id)}" title="${esc((b.title || b.url) + '\n' + b.url)}"><span class="bm-ic" data-fb="globe">${ic}</span><span class="bm-t">${esc(b.title || displayUrl(b.url))}</span></button>`;
    }).join('');
  }

  // ── Music bar ─────────────────────────────────────────────────
  S.musicSig = '';
  function updateMusic() {
    const st = S.state; const m = st.music || {};
    const show = !!(st.settings.layout && st.settings.layout.musicBar) && m.enabled !== false && !(st.settings.modules && st.settings.modules.music === false);
    els.musicBar.hidden = !show;
    if (!show) { S.musicSig = ''; return; }
    const cur = m.current || null;
    // Artwork is a data: URL, so fingerprint it instead of hashing/keeping the whole string in the signature.
    const art = cur && cur.artwork ? `${cur.artwork.length}:${cur.artwork.slice(0, 32)}:${cur.artwork.slice(-24)}` : '';
    const sig = JSON.stringify([cur && cur.title, cur && cur.artist, cur && cur.playing, cur && cur.service, art, cur && cur.canNext, cur && cur.canPrev, m.volume]);
    if (sig === S.musicSig) return;
    S.musicSig = sig;
    if (!cur) {
      els.mArt.innerHTML = icon('music', 15);
      els.mTitle.textContent = t('music.nothingPlaying');
      els.mArtist.textContent = t('music.nothingPlayingHint');
      els.mSvc.hidden = true;
      els.mPrev.disabled = true; els.mPlay.disabled = true; els.mNext.disabled = true;
      els.mPlay.innerHTML = icon('play', 14);
      els.mMeta.style.cursor = 'default';
      return;
    }
    els.mMeta.style.cursor = '';
    if (cur.artwork && /^data:image\//.test(cur.artwork)) els.mArt.innerHTML = `<img src="${esc(cur.artwork)}" alt="">`;
    else els.mArt.innerHTML = `<span class="eq${cur.playing ? ' on' : ''}"><i></i><i></i><i></i></span>`;
    els.mTitle.textContent = cur.title || t('music.unknownTitle');
    els.mArtist.textContent = cur.artist || cur.album || '';
    const svcKey = `music.service.${cur.service || ''}`;
    const svcText = t(svcKey);
    els.mSvc.textContent = svcText === svcKey ? String(cur.service || '').toUpperCase() : svcText;
    els.mSvc.hidden = !cur.service;
    els.mPrev.disabled = cur.canPrev === false;
    els.mNext.disabled = cur.canNext === false;
    els.mPlay.disabled = false;
    els.mPlay.innerHTML = icon(cur.playing ? 'pause' : 'play', 14);
    els.mPlay.title = t(cur.playing ? 'music.pause' : 'music.play');
    const vol = Math.round(Math.max(0, Math.min(1, typeof m.volume === 'number' ? m.volume : 1)) * 100);
    if (document.activeElement !== els.mVol) els.mVol.value = String(vol);
    els.mVolIcon.innerHTML = icon(vol === 0 ? 'volumeOff' : 'volume', 15);
  }
  function bindMusic() {
    els.mVol.addEventListener('input', () => {
      els.mVolIcon.innerHTML = icon(Number(els.mVol.value) === 0 ? 'volumeOff' : 'volume', 15);
    });
    els.mVol.addEventListener('change', () => {
      call('music', { action: 'volume', value: Math.max(0, Math.min(1, Number(els.mVol.value) / 100)) });
    });
  }

  // ── Toasts ────────────────────────────────────────────────────
  function renderToasts() {
    const toast = S.state && S.state.toast;
    if (!toast || toast.id === S.lastToastId) return;
    S.lastToastId = toast.id;
    const el = document.createElement('div');
    el.className = `ctoast ${toast.kind || 'info'}${toast.path ? ' link' : ''}`;
    el.innerHTML = `${icon(toast.kind === 'error' ? 'alert' : (toast.kind === 'ok' ? 'check' : 'info'), 14)}<span class="ctext"></span>`;
    el.querySelector('.ctext').textContent = toast.text || '';
    if (toast.path) { el.title = t('toast.openFile'); el.addEventListener('click', () => { call('toast.open', { path: toast.path }); el.remove(); }); }
    els.toasts.appendChild(el);
    while (els.toasts.children.length > 3) els.toasts.firstChild.remove();
    setTimeout(() => { try { el.remove(); } catch (_) {} }, 4600);
  }

  // ── Render everything ─────────────────────────────────────────
  function renderAll() {
    const st = S.state; if (!st) return;
    applyTheme(st);
    applyI18n();
    renderWorkspaces();
    renderTabs();
    if (els.winNewWrap) els.winNewWrap.classList.toggle('open', !!(st.overlayOpen && st.overlayOpen.tag === 'windows'));
    renderNav();
    renderToolbar();
    renderTbEditBar();
    syncOmni();
    renderBookmarks();
    updateMusic();
    renderToasts();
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

  // ── Events ────────────────────────────────────────────────────
  function onEvent(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'state' && msg.state) applyState(msg.state);
    else if (msg.type === 'sound') { if (window.PGSounds) window.PGSounds.play(msg.event); }
    else if (msg.type === 'focus-omnibox') { try { els.omni.focus(); els.omni.select(); } catch (_) {} }
    else if (msg.type === 'toolbar-edit') setTbEdit(msg.on !== false);
  }

  // Interface sounds for chrome controls: plain buttons → click, tab/window buttons → tab,
  // Game Mode toggle is muted here because the main process broadcasts gameOn/gameOff.
  function uiSound(act, id) {
    const snd = window.PGSounds; if (!snd) return;
    if (act === 'tb' && TB[id] && TB[id].game) return;
    snd.play((act === 'tab' || act === 'tab-close' || act === 'tab-new' || act === 'win-new') ? 'tab' : 'click');
  }

  function rectOf(el) { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; }
  function runAction(id) { call('action', { id }); }

  function bindDelegation() {
    els.app.addEventListener('click', (e) => {
      // Toolbar edit mode: × / resize grips / edit bar are handled here; normal actions are suspended.
      const tbeEl = e.target.closest ? e.target.closest('[data-tbe]') : null;
      if (tbeEl && els.app.contains(tbeEl)) { e.preventDefault(); e.stopPropagation(); tbEditAction(tbeEl.getAttribute('data-tbe'), tbeEl); return; }
      if (S.tbEdit && e.target.closest && e.target.closest('#toolbar')) {
        const host = e.target.closest('[data-tb]');
        if (host) { S.tbSel = host.getAttribute('data-tb'); refreshTb(); }
        e.preventDefault(); e.stopPropagation(); return;
      }
      const el = e.target.closest('[data-act]');
      if (!el || !els.app.contains(el)) return;
      const act = el.getAttribute('data-act'); const id = el.getAttribute('data-id') || '';
      uiSound(act, id);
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
        case 'action': {
          if (id === 'reload' && activeTab() && activeTab().loading) runAction('reload'); else runAction(id);
          break;
        }
        case 'shield': call('site.protection', {}); break;
        case 'tb': {
          const def = TB[id]; if (!def) break;
          if (def.game) call('game', { cmd: 'toggle' });
          else if (def.panel) call('panel', { kind: def.panel, rect: rectOf(el) });
          else if (def.action) runAction(def.action);
          break;
        }
        case 'perf': runAction('monitor'); break;
        case 'bm': call('bookmarks.open', { id }); break;
        case 'music': call('music', { action: el.getAttribute('data-cmd') }); break;
        case 'music-meta': { const cur = S.state && S.state.music && S.state.music.current; if (cur && cur.tabId) call('tabs.action', { cmd: 'activate', id: cur.tabId }); break; }
        default: break;
      }
    });
    els.app.addEventListener('change', (e) => {
      const t = e.target;
      if (!t || t.tagName !== 'INPUT' || t.type !== 'checkbox') return;
      if (window.PGSounds) window.PGSounds.play(t.checked ? 'toggleOn' : 'toggleOff');
    });
    els.app.addEventListener('contextmenu', (e) => {
      const inBar = e.target.closest && (e.target.closest('#toolbar') || e.target.closest('#tbEditBar'));
      if (S.tbEdit && inBar) {
        e.preventDefault();
        const host = e.target.closest('[data-tb]');
        if (host) { S.tbSel = host.getAttribute('data-tb'); refreshTb(); }
        return;
      }
      const el = e.target.closest('[data-act]');
      if (!el) {
        if (e.target.closest && e.target.closest('#toolbar')) { e.preventDefault(); call('toolbar.menu', { x: e.clientX, y: e.clientY }); }
        return;
      }
      const act = el.getAttribute('data-act'); const id = el.getAttribute('data-id') || '';
      let handled = true;
      if (act === 'tab') call('tabs.menu', { id, x: e.clientX, y: e.clientY });
      else if (act === 'group') call('tabs.groupMenu', { id, x: e.clientX, y: e.clientY });
      else if (act === 'ws') call('tabs.workspaceMenu', { id, x: e.clientX, y: e.clientY });
      else if (act === 'win-new' || act === 'win-menu') call('panel', { kind: 'windows', rect: rectOf(el) });
      else if (act === 'bm') call('bookmarks.menu', { id, x: e.clientX, y: e.clientY });
      else if (act === 'shield') { if (el.dataset.host) call('site.menu', { x: e.clientX, y: e.clientY }); else handled = false; }
      else if (act === 'tb' && id === 'game') call('game', { cmd: 'menu', x: e.clientX, y: e.clientY });
      else handled = false;
      // Anywhere else on the toolbar (buttons, perf chip, background) → toolbar menu (edit / reset / settings).
      if (!handled && e.target.closest && e.target.closest('#toolbar')) { call('toolbar.menu', { x: e.clientX, y: e.clientY }); handled = true; }
      if (handled) e.preventDefault();
    });
    // Middle click: close tab / open bookmark in a new background tab.
    els.app.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const act = el.getAttribute('data-act'); const id = el.getAttribute('data-id') || '';
      if (act === 'tab') { e.preventDefault(); call('tabs.action', { cmd: 'close', id }); }
      else if (act === 'bm') { e.preventDefault(); call('bookmarks.open', { id, newTab: true, background: true }); }
    });
    // Broken favicon fallback.
    els.app.addEventListener('error', (e) => {
      const img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      const box = img.closest('[data-fb]');
      if (box) box.innerHTML = icon(box.getAttribute('data-fb') || 'globe', 14);
    }, true);

    // Tab drag & drop reorder.
    els.strip.addEventListener('dragstart', (e) => {
      const tab = e.target.closest('.tab'); if (!tab) { e.preventDefault(); return; }
      S.dragId = tab.getAttribute('data-id');
      try { e.dataTransfer.setData('text/plain', S.dragId); e.dataTransfer.effectAllowed = 'move'; } catch (_) {}
      tab.classList.add('dragging');
    });
    const clearDrop = () => { els.strip.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after')); };
    els.strip.addEventListener('dragover', (e) => {
      if (!S.dragId) return;
      const tab = e.target.closest('.tab'); if (!tab || tab.getAttribute('data-id') === S.dragId) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      const r = tab.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      if (S.dropId !== tab.getAttribute('data-id') || S.dropAfter !== after) {
        clearDrop(); S.dropId = tab.getAttribute('data-id'); S.dropAfter = after;
        tab.classList.add(after ? 'drop-after' : 'drop-before');
      }
    });
    els.strip.addEventListener('drop', (e) => {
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
    els.strip.addEventListener('dragend', () => {
      clearDrop(); S.dragId = null; S.dropId = null;
      els.strip.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging'));
    });
  }

  // ── Layout reporting ──────────────────────────────────────────
  function reportHeight() {
    const h = Math.ceil(els.app.getBoundingClientRect().height);
    if (h > 0 && Math.abs(h - S.lastHeight) >= 1) { S.lastHeight = h; call('ui.chromeHeight', { height: h }); }
  }
  function updateCompact() {
    const w = document.documentElement.clientWidth;
    const level = w < 560 ? 3 : w < 660 ? 2 : w < 760 ? 1 : 0;
    if (level !== S.compact) { S.compact = level; if (S.state) renderToolbar(); }
  }
  function bindResize() {
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => { reportHeight(); });
      ro.observe(els.app);
      const ro2 = new ResizeObserver(() => { updateCompact(); clearTimeout(omniRectTimer); omniRectTimer = setTimeout(() => { reportOmniRect(); if (S.focused && S.typed && S.state && S.state.overlayOpen && S.state.overlayOpen.kind === 'suggestions') onOmniInput(); }, 80); });
      ro2.observe(els.omnibox);
    }
    window.addEventListener('resize', () => { updateCompact(); reportHeight(); reportOmniRect(); });
  }

  // ── Boot ──────────────────────────────────────────────────────
  async function init() {
    fillIcons();
    bindDelegation();
    bindToolbarDnD();
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && S.tbEdit) { e.preventDefault(); e.stopPropagation(); setTbEdit(false); }
    }, true);
    bindOmni();
    bindMusic();
    bindResize();
    if (!api) { els.strip.textContent = 'Bridge unavailable'; return; }
    api.onEvent(onEvent);
    const [d, st] = await Promise.all([call('i18n.dict', {}), call('state.get', {})]);
    setDict(d);
    if (st && st.state) applyState(st.state);
    else renderAll();
    S.inited = true;
    reportHeight();
    call('ui.ready', {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
