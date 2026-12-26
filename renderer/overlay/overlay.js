/* PELIX — overlay layer: suggestions, menus, dialogs, downloads/extensions panels, permissions,
   password prompts, translation popups, HUD and the split-view drag handle. */
(function () {
  'use strict';
  const api = window.pelixChrome;
  const h = PG.h;
  const esc = PG.esc;
  const icon = (n, s) => window.PGIcons.get(n, s || 16);
  const root = document.getElementById('root');
  const $ = (sel, scope) => (scope || root).querySelector(sel);
  const $$ = (sel, scope) => Array.from((scope || root).querySelectorAll(sel));

  const S = {
    ov: null, state: null, lang: '', langLoading: false,
    lastResize: '', raf: 0, menuOpenSub: '', menuActive: -1, rows: [],
    sugIndex: 0, hudTimer: null, hudSample: null, splitDrag: false
  };

  // ── Bridge ────────────────────────────────────────────────────
  function call(method, payload) {
    if (!api) return Promise.resolve({ ok: false, error: 'no_bridge' });
    return api.call(method, payload || {}).catch((err) => ({ ok: false, error: String(err && err.message ? err.message : err) }));
  }
  function send(cmd) { return call('overlay.command', cmd); }
  const t = (key, vars) => PG.t(key, vars);
  function safeFavicon(f) { return (typeof f === 'string' && /^(data:image\/|pelix:)/i.test(f)) ? f : ''; }
  function displayUrl(url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'pelix:') return `pelix://${u.hostname}${u.pathname}`;
      return `${u.hostname}${(u.pathname === '/' ? '' : u.pathname) + u.search + u.hash}`;
    } catch (_) { return String(url || ''); }
  }

  // ── Theme ─────────────────────────────────────────────────────
  function applyTheme(settings, cursors) {
    const th = (settings && settings.theme) || {};
    const r = document.documentElement.style;
    const set = (k, v) => { if (v !== undefined && v !== null && v !== '') r.setProperty(k, v); };
    set('--accent', th.accent); set('--accent2', th.accent2); set('--bg', th.bg); set('--surface', th.surface);
    set('--surface2', th.surface2); set('--text', th.text); set('--muted', th.muted);
    if (th.radius !== undefined) set('--radius', `${Math.max(0, Number(th.radius) || 0)}px`);
    r.setProperty('--border', `color-mix(in srgb, ${th.text || '#f3eef0'} 10%, transparent)`);
    document.documentElement.classList.toggle('anim-off', th.animations === 'off' || th.animations === 'reduced' || !!(settings && settings.modules && settings.modules.animations === false));
    if (window.PGCursors) window.PGCursors.apply(settings, cursors);
  }

  // ── Fit / resize reporting ────────────────────────────────────
  function scheduleFit() { if (S.raf) return; S.raf = requestAnimationFrame(fit); }
  function fit() {
    S.raf = 0;
    const o = S.ov; if (!o || o.kind === 'splitter') return;
    const panel = $('.ov-panel'); if (!panel) return;
    const rectW = (o.rect && o.rect.width) || 0;
    let w;
    if (o.kind === 'hud') w = rectW || (o.size && o.size.width) || 400;
    else w = Math.min((o.size && o.size.width) || 360, rectW || 640);
    w = Math.max(120, Math.min(640, Math.round(w)));
    panel.style.width = `${w}px`;
    const prevMax = panel.style.maxHeight;
    panel.style.maxHeight = 'none';
    const nat = Math.ceil(panel.getBoundingClientRect().height);
    panel.style.maxHeight = prevMax;
    const hgt = Math.max(30, Math.min(4000, nat));
    const key = `${w}x${hgt}`;
    if (key === S.lastResize) return;
    S.lastResize = key;
    call('overlay.resize', { width: w, height: hgt });
  }

  // ── Render dispatcher ─────────────────────────────────────────
  function render() {
    const o = S.ov; if (!o) return;
    if (S.state) applyTheme(S.state.settings, S.state.media && S.state.media.cursors);
    const prevScroll = {};
    $$('[data-scroll]').forEach((el) => { prevScroll[el.getAttribute('data-scroll')] = el.scrollTop; });
    root.className = 'ov-root' + (o.modal ? ' modal' : '') + (o.kind === 'hud' ? ' hud' : '') + (o.kind === 'splitter' ? ' splitter' : '');
    root.innerHTML = '';
    let node = null;
    switch (o.kind) {
      case 'suggestions': node = buildSuggestions(o); break;
      case 'menu': node = buildMenu(o); break;
      case 'confirm': node = buildConfirm(o); break;
      case 'prompt': node = buildPrompt(o); break;
      case 'downloads': node = buildDownloads(o); break;
      case 'extensions': node = buildExtensions(o); break;
      case 'permission': node = buildPermission(o); break;
      case 'password-save': node = buildPassword(o); break;
      case 'translate': node = buildTranslate(o); break;
      case 'hud': node = buildHud(o); break;
      case 'splitter': node = buildSplitter(o); break;
      case 'setup': node = buildSetup(o); break;
      default: node = h('div', { class: 'ov-panel', style: { width: '320px', padding: '16px' }, text: String(o.kind || '') });
    }
    if (node) root.appendChild(node);
    $$('[data-scroll]').forEach((el) => { const k = el.getAttribute('data-scroll'); if (prevScroll[k] !== undefined) el.scrollTop = prevScroll[k]; });
    scheduleFit();
  }

  // ── Suggestions ───────────────────────────────────────────────
  const SUG_ICON = { search: 'search', url: 'globe', history: 'history', bookmark: 'bookmark' };
  function pickSug(i) {
    const o = S.ov; if (!o || o.kind !== 'suggestions') return;
    const items = (o.data && o.data.items) || [];
    if (i < 0 || i >= items.length) return;
    send({ cmd: 'suggest:pick', index: i });
  }
  function highlightSug(i) {
    const o = S.ov; if (!o || o.kind !== 'suggestions') return;
    const items = (o.data && o.data.items) || [];
    if (!items.length) return;
    const idx = Math.max(0, Math.min(items.length - 1, i));
    if (idx === S.sugIndex) return;
    S.sugIndex = idx;
    call('omnibox.highlight', { index: idx });
  }
  function buildSuggestions(o) {
    const d = o.data || {}, items = Array.isArray(d.items) ? d.items : [];
    S.sugIndex = Math.max(0, Math.min(items.length - 1, Number(d.activeIndex) || 0));
    const w = Math.min((o.size && o.size.width) || 520, (o.rect && o.rect.width) || 520);
    const list = h('div', { class: 'sug-list', role: 'listbox' }, items.map((it, i) => {
      const fav = safeFavicon(it.favicon);
      const ic = fav ? h('img', { src: fav, alt: '', draggable: 'false' }) : h('span', { class: 'html', html: icon(SUG_ICON[it.type] || 'globe', 15) });
      const typeKey = `suggest.type.${it.type || ''}`;
      const typeText = t(typeKey);
      return h('div', {
        class: `sug-row${i === S.sugIndex ? ' active' : ''}${it.primary ? ' primary' : ''}`, role: 'option',
        'data-sug': String(i), 'aria-selected': i === S.sugIndex ? 'true' : 'false'
      },
        h('span', { class: `sug-ic${fav ? ' fav' : ''}` }, ic),
        h('span', { class: 'sug-main' },
          h('span', { class: 'sug-t', text: it.title || displayUrl(it.url) || '' }),
          it.subtitle ? h('span', { class: 'sug-s', text: it.subtitle }) : null
        ),
        (it.type && typeText !== typeKey) ? h('span', { class: 'sug-type', text: typeText }) : null
      );
    }));
    return h('div', { class: 'ov-panel ov-sug', style: { width: `${Math.round(w)}px` } },
      list,
      h('div', { class: 'sug-foot' }, h('span', { class: 'sug-hint', text: t('suggest.footer') }))
    );
  }

  // ── Menus (inline expandable submenus) ────────────────────────
  function buildMenu(o) {
    const d = o.data || {}, items = Array.isArray(d.items) ? d.items : [];
    const rows = [];
    for (const it of items) {
      if (!it) continue;
      if (it.separator) { rows.push({ sep: true }); continue; }
      if (it.header) { rows.push({ header: String(it.header) }); continue; }
      rows.push({ item: it, depth: 0 });
      if (it.id && it.submenu && Array.isArray(it.submenu) && S.menuOpenSub === it.id) {
        for (const sub of it.submenu) {
          if (!sub) continue;
          if (sub.separator) rows.push({ sep: true, depth: 1 });
          else if (!sub.header) rows.push({ item: sub, depth: 1, parentId: it.id });
        }
      }
    }
    S.rows = rows;
    const w = Math.min((o.size && o.size.width) || 280, (o.rect && o.rect.width) || 280);
    const list = h('div', { class: 'menu-list', role: 'menu' });
    let sepIdx = 0;
    rows.forEach((r, i) => {
      if (r.sep) { list.appendChild(h('div', { class: 'menu-sep', style: r.depth ? { marginLeft: '24px' } : undefined })); sepIdx++; return; }
      if (r.header) { list.appendChild(h('div', { class: 'menu-head', text: r.header })); return; }
      const it = r.item;
      const hasSub = Array.isArray(it.submenu) && it.submenu.length > 0;
      const open = hasSub && S.menuOpenSub === it.id;
      const cls = ['menu-row'];
      if (i === S.menuActive) cls.push('active');
      if (it.disabled) cls.push('disabled');
      if (it.danger) cls.push('danger');
      if (open) cls.push('open');
      let ind = null;
      if (it.checked) ind = h('span', { class: 'html', html: icon('check', 14) });
      else if (it.color) ind = h('span', { class: 'cdot', style: { background: it.color } });
      const row = h('div', {
        class: cls.join(' '), role: 'menuitem', 'aria-disabled': it.disabled ? 'true' : 'false', 'data-row': String(i),
        'data-depth': String(r.depth || 0), style: r.depth ? { '--depth': String(r.depth) } : undefined
      },
        h('span', { class: 'menu-ind' }, ind),
        it.icon ? h('span', { class: 'm-ic', html: icon(it.icon, 15) }) : null,
        h('span', { class: 'm-label', text: it.label || '' }),
        it.shortcut ? h('span', { class: 'm-key', text: it.shortcut }) : null,
        hasSub ? h('span', { class: 'm-arrow', html: icon('chevronRight', 13) }) : null
      );
      list.appendChild(row);
    });
    const panel = h('div', { class: 'ov-panel ov-menu', style: { width: `${Math.round(w)}px` } });
    if (d.header) panel.appendChild(h('div', { class: 'menu-head', text: String(d.header) }));
    panel.appendChild(list);
    return panel;
  }
  function menuSelectable(r) { return !!(r && r.item && !r.item.disabled); }
  function setMenuActive(i) {
    S.menuActive = i;
    $$('.menu-row').forEach((el) => el.classList.toggle('active', Number(el.getAttribute('data-row')) === i));
    const cur = $(`.menu-row[data-row="${i}"]`);
    if (cur) { try { cur.scrollIntoView({ block: 'nearest' }); } catch (_) {} }
  }
  function moveMenu(delta) {
    const n = S.rows.length; if (!n) return;
    let i = S.menuActive;
    for (let k = 0; k < n; k++) {
      i = (i + delta + n) % n;
      if (menuSelectable(S.rows[i])) { setMenuActive(i); return; }
    }
  }
  function openSubmenu(id, focusFirst) {
    if (!id) return;
    S.menuOpenSub = id; S.menuActive = -1;
    render();
    if (focusFirst) {
      const idx = S.rows.findIndex((r) => r.item && r.item.id === id);
      S.menuActive = idx;
      moveMenu(1);
    }
  }
  function closeSubmenu() {
    const id = S.menuOpenSub; if (!id) return;
    S.menuOpenSub = ''; S.menuActive = -1;
    render();
    const idx = S.rows.findIndex((r) => r.item && r.item.id === id);
    if (idx >= 0) setMenuActive(idx);
  }
  function activateMenu() {
    const r = S.rows[S.menuActive];
    if (!menuSelectable(r)) return;
    if (Array.isArray(r.item.submenu) && r.item.submenu.length) {
      if (S.menuOpenSub === r.item.id) closeSubmenu(); else openSubmenu(r.item.id, true);
      return;
    }
    send({ cmd: 'menu:select', itemId: r.item.id });
  }

  // ── Easy Setup: compact Opera GX-style quick customization panel ──
  const ST_WP_KEY = { 'crimson-abyss': 'crimsonAbyss', 'carbon-pulse': 'carbonPulse', 'ember-horizon': 'emberHorizon', 'graphite-grid': 'graphiteGrid' };
  function setupState() {
    const st = S.state || {};
    const s = st.settings || {};
    return { settings: s, theme: s.theme || {}, layout: s.layout || {}, startPage: s.startPage || {} };
  }
  function buildSetup() {
    const PS = window.PGPresets || { PRESETS: [], ACCENTS: [], BUILTIN_WALLPAPERS: [], LIVE_WALLPAPERS: [], matchPreset: () => false };
    const st = setupState();
    const th = st.theme, lay = st.layout, wp = st.startPage.wallpaper || {};
    const wpType = wp.type || 'builtin', wpVal = wp.value || '';
    const panel = h('div', { class: 'ov-panel ov-setup' });

    panel.appendChild(h('div', { class: 'st-head' },
      h('span', { class: 'st-head-ic', html: icon('palette', 15) }),
      h('span', { class: 'st-title', text: t('setup.title') }),
      h('span', { class: 'st-badge', text: 'GX' }),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'ov-ibtn', 'data-ov': 'close', 'aria-label': t('setup.close'), title: t('setup.close'), html: icon('x', 14) })
    ));

    const body = h('div', { class: 'st-body' });
    const section = (title, ...kids) => h('section', { class: 'st-sec' }, h('div', { class: 'st-h', text: title }), ...kids);

    // 1. One-click styles (palette + shape + wallpaper bundled by the preset).
    const presets = h('div', { class: 'st-presets' });
    for (const p of PS.PRESETS) {
      const active = PS.matchPreset(th, p);
      const bars = h('div', { class: 'st-bars' }, [p.colors.bg, p.colors.surface, p.colors.surface2, p.colors.accent, p.colors.accent2].map((c) => h('span', { style: { background: c } })));
      presets.appendChild(h('button', {
        type: 'button', class: `st-preset${active ? ' active' : ''}`, 'data-ov': 'st-set', 'data-st-preset': p.id,
        'data-patch': JSON.stringify(PS.presetPatch(p)), 'aria-pressed': active ? 'true' : 'false', title: t(`settings.preset.${p.id}`)
      }, bars, h('span', { class: 'st-preset-nm', text: t(`settings.preset.${p.id}`) })));
    }
    body.appendChild(section(t('setup.style'), presets));

    // 2. Accent swatches.
    const sw = h('div', { class: 'st-swatches' });
    for (const a of PS.ACCENTS) {
      const active = String(th.accent || '').toLowerCase() === a.c;
      sw.appendChild(h('button', {
        type: 'button', class: `st-swatch${active ? ' active' : ''}`, 'data-ov': 'st-set', 'data-st-accent': a.id,
        'data-patch': JSON.stringify(PS.accentPatch(a)), title: t(`settings.accentColor.${a.id}`), 'aria-label': t(`settings.accentColor.${a.id}`),
        style: { background: `linear-gradient(135deg, ${a.c}, ${a.c2})` }
      }));
    }
    body.appendChild(section(t('setup.accent'), sw));

    // 3. Density + tab shape as compact segmented controls.
    const seg = (name, opts, cur) => h('div', { class: 'st-seg', role: 'group' }, opts.map((op) => {
      const active = String(op.value) === String(cur);
      return h('button', {
        type: 'button', class: `st-segbtn${active ? ' active' : ''}`, 'data-ov': 'st-set', 'data-st-seg': name, 'data-val': String(op.value),
        'data-patch': JSON.stringify({ [op.path]: op.value }), 'aria-pressed': active ? 'true' : 'false', text: op.label
      });
    }));
    body.appendChild(h('div', { class: 'st-cols' },
      section(t('settings.density'), seg('density', [
        { value: 'comfortable', label: t('settings.densityComfortable'), path: 'theme.density' },
        { value: 'compact', label: t('settings.densityCompact'), path: 'theme.density' }
      ], th.density || 'comfortable')),
      section(t('settings.tabStyle'), seg('tabStyle', [
        { value: 'rounded', label: t('setup.tabRounded'), path: 'theme.tabStyle' },
        { value: 'square', label: t('setup.tabSquare'), path: 'theme.tabStyle' },
        { value: 'pill', label: t('setup.tabPill'), path: 'theme.tabStyle' }
      ], th.tabStyle || 'rounded'))
    ));

    // 4. Panel & effect toggles.
    const chip = (label, ic, active, patch, attr) => h('button', {
      type: 'button', class: `st-chip${active ? ' active' : ''}`, 'data-ov': 'st-set', 'data-patch': JSON.stringify(patch),
      'aria-pressed': active ? 'true' : 'false', ...(attr || {})
    }, h('span', { class: 'st-chip-ic', html: icon(ic, 14) }), h('span', { text: label }));
    const glowOn = Number(th.glowStrength === undefined ? 0.55 : th.glowStrength) > 0.05;
    const sbOn = !!(lay.sidebar && lay.sidebar.visible);
    const vtOn = lay.tabPosition === 'left';
    const chips = h('div', { class: 'st-chips' },
      chip(t('setup.tgBookmarks'), 'bookmark', !!lay.bookmarksBar, { 'layout.bookmarksBar': !lay.bookmarksBar }, { 'data-st-tg': 'bookmarks' }),
      chip(t('setup.tgMusic'), 'music', !!lay.musicBar, { 'layout.musicBar': !lay.musicBar }, { 'data-st-tg': 'music' }),
      chip(t('setup.tgSidebar'), 'sidebar', sbOn, { 'layout.sidebar.visible': !sbOn }, { 'data-st-tg': 'sidebar' }),
      chip(t('setup.tgVerticalTabs'), 'layout', vtOn, { 'layout.tabPosition': vtOn ? 'top' : 'left' }, { 'data-st-tg': 'vertical' }),
      chip(t('setup.tgGlow'), 'sparkles', glowOn, { 'theme.glowStrength': glowOn ? 0 : 0.55 }, { 'data-st-tg': 'glow' }),
      chip(t('setup.tgBlur'), 'layers', th.blur !== false, { 'theme.blur': th.blur === false }, { 'data-st-tg': 'blur' })
    );
    body.appendChild(section(t('setup.panels'), chips));

    // 5. Wallpapers: none, four built-in stills and four live scenes (static thumbnails; no canvases here).
    const walls = h('div', { class: 'st-walls' });
    const wallBtn = (type, value, label, active, cls, style, ic) => h('button', {
      type: 'button', class: `st-wall${active ? ' active' : ''}${cls ? ' ' + cls : ''}`, 'data-ov': 'st-set', 'data-st-wall': type === 'none' ? 'none' : value,
      'data-patch': JSON.stringify(type === 'none' ? { 'startPage.wallpaper.type': 'none' } : { 'startPage.wallpaper.type': type, 'startPage.wallpaper.value': value }),
      title: label, 'aria-label': label, 'aria-pressed': active ? 'true' : 'false'
    }, h('span', { class: 'st-wall-th', style: style || {} }, ic ? h('span', { class: 'st-wall-ic', html: icon(ic, 16) }) : null),
    h('span', { class: 'st-wall-nm', text: label }));
    walls.appendChild(wallBtn('none', '', t('setup.wallNone'), wpType === 'none', 'none', null, 'image'));
    for (const id of PS.BUILTIN_WALLPAPERS) {
      walls.appendChild(wallBtn('builtin', id, t(`settings.wp.${ST_WP_KEY[id] || id}`), wpType === 'builtin' && wpVal === id, 'builtin', { backgroundImage: `url("pelix://assets/wallpapers/thumbs/${id}.png")` }));
    }
    for (const id of PS.LIVE_WALLPAPERS) {
      walls.appendChild(wallBtn('live', id, t(`settings.wpLive.${id}`), wpType === 'live' && wpVal === id, `live live-${id}`));
    }
    body.appendChild(section(t('setup.wallpaper'), walls));
    panel.appendChild(body);

    panel.appendChild(h('div', { class: 'st-foot' },
      h('button', { type: 'button', class: 'st-link', 'data-ov': 'st-settings' },
        h('span', { class: 'st-link-ic', html: icon('settings', 13) }), h('span', { text: t('setup.allSettings') })),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'ov-btn ghost sm', 'data-ov': 'st-set', 'data-st-reset': '1', 'data-patch': JSON.stringify(PS.presetPatch(PS.PRESETS[0])) },
        h('span', { class: 'html', html: icon('restore', 13) }), h('span', { text: t('setup.reset') }))
    ));
    return panel;
  }

  // ── Confirm dialog ────────────────────────────────────────────
  function buildConfirm(o) {
    const d = o.data || {};
    const panel = h('div', { class: 'ov-panel ov-modal' },
      h('div', { class: `ov-modal-ic${d.danger ? ' danger' : ''}`, html: icon(d.danger ? 'alert' : 'info', 20) }),
      h('div', { class: 'ov-modal-t', text: d.title || '' }),
      d.message ? h('div', { class: 'ov-modal-m', text: d.message }) : null,
      h('div', { class: 'ov-actions' },
        h('button', { class: 'ov-btn ghost', 'data-ov': 'confirm', 'data-val': '0', text: d.cancelLabel || t('dialog.cancel') }),
        h('button', { class: `ov-btn ${d.danger ? 'danger' : 'primary'}`, 'data-ov': 'confirm', 'data-val': '1', text: d.confirmLabel || t('dialog.confirm') })
      )
    );
    return panel;
  }

  // ── Prompt dialog ─────────────────────────────────────────────
  function submitPrompt() {
    const o = S.ov; if (!o || o.kind !== 'prompt') return;
    const el = $('#promptInput');
    const val = el ? String(el.value || '').trim() : '';
    send({ cmd: 'prompt', value: val });
  }
  function buildPrompt(o) {
    const d = o.data || {};
    const multiline = !!d.multiline;
    const control = multiline
      ? h('textarea', { class: 'ov-input', id: 'promptInput', rows: '4', placeholder: d.placeholder || '', maxlength: String(d.maxLength || 120) })
      : h('input', { class: 'ov-input', id: 'promptInput', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: d.placeholder || '', maxlength: String(d.maxLength || 120) });
    control.value = d.value || '';
    const panel = h('div', { class: 'ov-panel ov-modal' },
      h('div', { class: 'ov-modal-t', text: d.title || '' }),
      h('div', { class: 'ov-field' },
        d.label ? h('label', { for: 'promptInput', text: d.label }) : null,
        control
      ),
      multiline ? h('div', { class: 'ov-hint', text: t('prompt.multilineHint') }) : null,
      h('div', { class: 'ov-actions' },
        h('button', { class: 'ov-btn ghost', 'data-ov': 'prompt', 'data-val': '0', text: d.cancelLabel || t('dialog.cancel') }),
        h('button', { class: 'ov-btn primary', 'data-ov': 'prompt', 'data-val': '1', text: d.confirmLabel || t('dialog.ok') })
      )
    );
    return panel;
  }

  // ── Downloads panel ───────────────────────────────────────────
  function dlIcon(mime) {
    const m = String(mime || '').toLowerCase();
    if (/image\//.test(m)) return 'image';
    if (/video\//.test(m)) return 'play';
    if (/audio\//.test(m)) return 'music';
    if (/zip|rar|7z|tar|gzip/.test(m)) return 'layers';
    if (/pdf|document|word|excel|text/.test(m)) return 'file';
    return 'download';
  }
  function dlActions(it) {
    const state = it.state || '';
    const btns = [];
    const add = (action, ic, titleKey, cls) => btns.push(h('button', {
      class: `ov-ibtn${cls ? ' ' + cls : ''}`, title: t(titleKey), 'data-ov': 'dl', 'data-action': action, 'data-id': it.id, html: icon(ic, 15)
    }));
    if (it.canPause) add('pause', 'pause', 'downloads.action.pause');
    if (it.canResume) add('resume', 'play', 'downloads.action.resume');
    if (it.canCancel) add('cancel', 'x', 'downloads.action.cancel', 'danger');
    if (state === 'completed') {
      add('openFile', 'external', 'downloads.action.openFile');
      add('openFolder', 'folder', 'downloads.action.openFolder');
      if (it.scanStatus === 'scanning' || it.scanStatus === 'pending') btns.push(h('span', { class: 'ov-ibtn', title: t('downloads.scanStatus.' + it.scanStatus), html: '<span class="spin"></span>' }));
      else add('scan', 'shield', 'downloads.action.scan');
      add('remove', 'trash', 'downloads.action.remove', 'danger');
    } else if (state === 'cancelled' || state === 'interrupted') {
      add('retry', 'refresh', 'downloads.action.retry');
      if (it.savePath) add('openFolder', 'folder', 'downloads.action.openFolder');
      add('remove', 'trash', 'downloads.action.remove', 'danger');
    } else if (state === 'paused' || state === 'queued') {
      add('remove', 'trash', 'downloads.action.remove', 'danger');
    }
    return btns;
  }
  function buildDownloads(o) {
    const d = o.data || {}, items = Array.isArray(d.items) ? d.items : [];
    const finished = items.some((i) => i.state === 'completed' || i.state === 'cancelled' || i.state === 'interrupted');
    const panel = h('div', { class: 'ov-panel ov-panel-list' },
      h('div', { class: 'ov-head' },
        h('span', { class: 'ov-title', html: `${icon('download', 16)}<span>${esc(t('downloads.title'))}</span>` }),
        items.length ? h('span', { class: 'ov-count', text: String(items.length) }) : null,
        h('span', { class: 'spacer' }),
        h('button', { class: 'ov-ibtn', title: t('downloads.openFolder'), 'data-ov': 'dl', 'data-action': 'openDir', html: icon('folder', 15) }),
        finished ? h('button', { class: 'ov-ibtn', title: t('downloads.clearFinished'), 'data-ov': 'dl', 'data-action': 'clearFinished', html: icon('trash', 15) }) : null,
        h('button', { class: 'ov-ibtn', title: t('dialog.close'), 'data-ov': 'close', html: icon('x', 15) })
      )
    );
    if (!items.length) {
      panel.appendChild(h('div', { class: 'ov-empty' },
        h('div', { class: 'ic', html: icon('download', 22) }),
        h('div', { class: 't', text: t('downloads.empty') }),
        h('div', { class: 's', text: t('downloads.emptyHint') })
      ));
      return panel;
    }
    const list = h('div', { class: 'ov-list', 'data-scroll': 'dlList' });
    for (const it of items) {
      const state = it.state || 'queued';
      const total = Number(it.totalBytes) || 0, recv = Number(it.receivedBytes) || 0;
      const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((recv / total) * 100))) : (state === 'completed' ? 100 : 0);
      const meta = [];
      meta.push(h('span', { class: `dl-state s-${state}`, text: t(`downloads.state.${state}`) }));
      if (it.scanStatus && it.scanStatus !== 'not_scanned') meta.push(h('span', { class: `dl-scan ${it.scanStatus}`, text: t(`downloads.scanStatus.${it.scanStatus}`), title: it.scanDetail || '' }));
      const sizeText = total > 0 ? `${PG.formatBytes(recv)} / ${PG.formatBytes(total)}` : PG.formatBytes(recv);
      meta.push(h('span', { text: sizeText }));
      if (state === 'downloading' && it.speed > 0) meta.push(h('span', { text: `· ${PG.formatSpeed(it.speed)}` }));
      if (it.private) meta.push(h('span', { text: `· ${t('window.privateBadge')}` }));
      const row = h('div', { class: `dl-row${state === 'paused' ? ' paused' : ''}` },
        h('div', { class: 'dl-ic', html: icon(dlIcon(it.mime), 17) }),
        h('div', { class: 'dl-main' },
          h('div', { class: 'dl-name', text: it.filename || 'file', title: it.savePath || it.url || '' }),
          h('div', { class: 'dl-meta' }, meta),
          (state === 'downloading' || state === 'queued' || state === 'paused') ? h('div', { class: 'dl-progress' }, h('i', { style: { width: `${state === 'queued' ? 0 : pct}%` } })) : null
        ),
        h('div', { class: 'dl-actions' }, dlActions(it))
      );
      list.appendChild(row);
    }
    panel.appendChild(list);
    if (d.directory) panel.appendChild(h('div', { class: 'dl-foot' }, h('span', { class: 'html', html: icon('folder', 13) }), h('span', { class: 'path', text: d.directory, title: d.directory })));
    return panel;
  }

  // ── Extensions panel ──────────────────────────────────────────
  function buildExtensions(o) {
    const d = o.data || {}, items = Array.isArray(d.items) ? d.items : [];
    const apis = Array.isArray(d.supportedApis) ? d.supportedApis.join(', ') : '';
    const panel = h('div', { class: 'ov-panel ov-panel-list' },
      h('div', { class: 'ov-head' },
        h('span', { class: 'ov-title', html: `${icon('puzzle', 16)}<span>${esc(t('extensions.title'))}</span>` }),
        items.length ? h('span', { class: 'ov-count', text: String(items.length) }) : null,
        h('span', { class: 'spacer' }),
        h('button', { class: 'ov-ibtn', title: t('extensions.installFolder'), 'data-ov': 'ext', 'data-action': 'installFolder', html: icon('folder', 15) }),
        h('button', { class: 'ov-ibtn', title: t('extensions.installCrx'), 'data-ov': 'ext', 'data-action': 'installCrx', html: icon('upload', 15) }),
        h('button', { class: 'ov-ibtn', title: t('extensions.installCws'), 'data-ov': 'ext', 'data-action': 'installCws', html: icon('cloud', 15) }),
        h('button', { class: 'ov-ibtn', title: t('dialog.close'), 'data-ov': 'close', html: icon('x', 15) })
      )
    );
    if (!items.length) {
      panel.appendChild(h('div', { class: 'ov-empty' },
        h('div', { class: 'ic', html: icon('puzzle', 22) }),
        h('div', { class: 't', text: t('extensions.empty') }),
        h('div', { class: 's', text: t('extensions.emptyHint') }),
        h('div', { class: 'ov-empty-actions' },
          h('button', { class: 'ov-btn sm', 'data-ov': 'ext', 'data-action': 'installFolder', html: `${icon('folder', 14)}<span>${esc(t('extensions.installFolder'))}</span>` }),
          h('button', { class: 'ov-btn sm', 'data-ov': 'ext', 'data-action': 'installCrx', html: `${icon('upload', 14)}<span>${esc(t('extensions.installCrxShort'))}</span>` }),
          h('button', { class: 'ov-btn sm', 'data-ov': 'ext', 'data-action': 'installCws', html: `${icon('cloud', 14)}<span>${esc(t('extensions.installCwsShort'))}</span>` })
        )
      ));
    } else {
      const list = h('div', { class: 'ov-list', 'data-scroll': 'extList' });
      for (const e of items) {
        const badges = [];
        badges.push(h('span', { class: `ext-badge ${e.enabled ? 'ok' : ''}`, text: t(e.enabled ? 'extensions.badge.enabled' : 'extensions.badge.disabled') }));
        if (e.enabled && e.loaded) badges.push(h('span', { class: 'ext-badge ok', text: t('extensions.badge.loaded') }));
        if (e.enabled && !e.loaded) badges.push(h('span', { class: 'ext-badge err', text: t('extensions.badge.notLoaded') }));
        if (e.source) badges.push(h('span', { class: 'ext-badge', text: t(`extensions.source.${e.source}`) }));
        if (e.partial) badges.push(h('span', { class: 'ext-badge partial', text: t('extensions.badge.partial') }));
        if (e.enabled && !e.compatible) badges.push(h('span', { class: 'ext-badge warn', text: t('extensions.badge.incompatible') }));
        const perms = [].concat(e.permissions || [], e.hostPermissions || []);
        const controls = h('div', { class: 'ext-controls' });
        if (e.enabled) controls.appendChild(h('button', { class: 'ov-btn sm ghost', 'data-ov': 'ext', 'data-action': 'disable', 'data-id': e.id, html: `${icon('power', 13)}<span>${esc(t('extensions.disable'))}</span>` }));
        else controls.appendChild(h('button', { class: 'ov-btn sm', 'data-ov': 'ext', 'data-action': 'enable', 'data-id': e.id, html: `${icon('play', 13)}<span>${esc(t('extensions.enable'))}</span>` }));
        if (e.optionsPage) controls.appendChild(h('button', { class: 'ov-btn sm ghost', 'data-ov': 'ext', 'data-action': 'openOptions', 'data-id': e.id, html: `${icon('settings', 13)}<span>${esc(t('extensions.options'))}</span>` }));
        if (e.source === 'cws' && e.cwsId) controls.appendChild(h('button', { class: 'ov-btn sm ghost', 'data-ov': 'ext', 'data-action': 'update', 'data-id': e.id, html: `${icon('refresh', 13)}<span>${esc(t('extensions.update'))}</span>` }));
        controls.appendChild(h('button', { class: 'ov-btn sm ghost', 'data-ov': 'ext', 'data-action': 'remove', 'data-id': e.id, html: `${icon('trash', 13)}<span>${esc(t('extensions.remove'))}</span>` }));
        controls.appendChild(h('label', { class: 'ext-priv', title: t('extensions.privateHint') },
          h('input', { type: 'checkbox', 'data-ext-priv': e.id, checked: !!e.privateAllowed }),
          h('span', { text: t('extensions.privateAllowed') })
        ));
        const row = h('div', { class: `ext-row${e.enabled ? '' : ' off'}` },
          h('div', { class: 'ext-top' },
            h('span', { class: 'ext-ic', html: icon('puzzle', 16) }),
            h('span', { class: 'ext-name', text: e.name || e.id, title: e.name || '' }),
            h('span', { class: 'ext-ver', text: e.version ? `v${e.version}` : '' }),
            h('button', { class: 'ext-switch', role: 'switch', 'aria-checked': e.enabled ? 'true' : 'false', title: t(e.enabled ? 'extensions.disable' : 'extensions.enable'), 'data-ov': 'ext', 'data-action': e.enabled ? 'disable' : 'enable', 'data-id': e.id })
          ),
          e.description ? h('div', { class: 'ext-desc', text: e.description }) : null,
          h('div', { class: 'ext-badges' }, badges),
          e.loadError ? h('div', { class: 'ext-err', text: `${t('extensions.loadErrorLabel')}: ${e.loadError}` }) : null,
          perms.length ? h('div', { class: 'ext-perms', text: `${t('extensions.permissionsLabel')}: ${perms.join(', ')}` }) : null,
          controls
        );
        list.appendChild(row);
      }
      panel.appendChild(list);
    }
    if (apis) panel.appendChild(h('div', { class: 'ext-note', html: `${esc(t('extensions.apisNote'))}: <code>${esc(apis)}</code>` }));
    return panel;
  }

  // ── Permission dialog ─────────────────────────────────────────
  function buildPermission(o) {
    const d = o.data || {};
    const key = String(d.key || 'unknown');
    const titleKey = `perm.title.${key}`;
    let title = t(titleKey); if (title === titleKey) title = t('perm.title.unknown');
    const descKey = `perm.desc.${key}`;
    let desc = t(descKey, { host: d.host || d.origin || '' });
    if (desc === descKey) desc = t('perm.desc.other', { host: d.host || d.origin || '' });
    const ic = key.includes('camera') ? 'camera' : key === 'microphone' ? 'volume' : key === 'notifications' ? 'bell' : key === 'geolocation' ? 'pin' : key === 'clipboard' ? 'copy' : key === 'midi' ? 'music' : 'shield';
    const allowBtn = h('button', { class: 'ov-btn primary', 'data-ov': 'perm', 'data-allow': '1', text: t('perm.allow') });
    const denyBtn = h('button', { class: 'ov-btn ghost', 'data-ov': 'perm', 'data-allow': '0', text: t('perm.block') });
    return h('div', { class: 'ov-panel ov-modal ov-perm' },
      h('div', { class: 'perm-head' },
        h('div', { class: 'ov-modal-ic', html: icon(ic, 20) }),
        h('div', { class: 'perm-head-txt' },
          h('div', { class: 'ov-modal-t', text: title }),
          h('div', { class: 'ov-modal-m', text: desc })
        )
      ),
      h('div', { class: 'ov-origin perm-origin', text: d.origin || d.host || '' }),
      h('label', { class: 'ov-check' },
        h('input', { type: 'checkbox', id: 'permRemember', checked: true }),
        h('span', { text: t('perm.remember') })
      ),
      h('div', { class: 'ov-actions' }, denyBtn, allowBtn)
    );
  }
  function respondPermission(allow) {
    const cb = $('#permRemember');
    send({ cmd: 'perm:respond', allow: !!allow, remember: allow ? (!cb || cb.checked) : false });
  }

  // ── Password save / setup / unlock ────────────────────────────
  function pwInput(id, placeholder) {
    return h('input', { class: 'ov-input', id, type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: placeholder || '' });
  }
  function buildPassword(o) {
    const d = o.data || {};
    const mode = d.mode || 'save';
    const title = mode === 'setup' ? t('password.setupTitle') : mode === 'unlock' ? t('password.unlockTitle') : t('password.saveTitle');
    const host = d.host || d.origin || '';
    const panel = h('div', { class: 'ov-panel ov-modal ov-pw' },
      h('div', { class: 'perm-head' },
        h('div', { class: 'ov-modal-ic', html: icon(mode === 'save' ? 'key' : 'lock', 20) }),
        h('div', { class: 'perm-head-txt' },
          h('div', { class: 'ov-modal-t', text: title }),
          h('div', { class: 'ov-modal-m', text: mode === 'setup' ? t('password.setupDesc') : mode === 'unlock' ? t('password.unlockDesc') : t('password.saveDesc', { host }) })
        )
      )
    );
    if (mode === 'save') {
      panel.appendChild(h('div', { class: 'pw-account' },
        h('span', { class: 'html', html: icon('user', 14) }),
        h('span', { class: 'u', text: d.username || t('password.noUsername') }),
        h('span', { class: 'h', text: host })
      ));
    } else {
      const form = h('div', { class: 'pw-form' });
      form.appendChild(h('div', { class: 'ov-field' },
        h('label', { for: 'pwMaster', text: mode === 'setup' ? t('password.masterNew') : t('password.master') }),
        pwInput('pwMaster', t('password.masterPlaceholder'))
      ));
      if (mode === 'setup') {
        form.appendChild(h('div', { class: 'ov-field' },
          h('label', { for: 'pwConfirm', text: t('password.masterConfirm') }),
          pwInput('pwConfirm', t('password.masterConfirmPlaceholder'))
        ));
        form.appendChild(h('div', { class: 'ov-hint', text: t('password.setupHint') }));
      }
      panel.appendChild(form);
    }
    panel.appendChild(h('div', { class: 'ov-error', id: 'pwError', hidden: !d.error, text: d.error || '' }));
    const btns = h('div', { class: 'pw-btns' });
    if (mode === 'save') {
      btns.appendChild(h('button', { class: 'ov-btn ghost', 'data-ov': 'pw', 'data-action': 'dismiss', text: t('password.notNow') }));
      btns.appendChild(h('button', { class: 'ov-btn ghost', 'data-ov': 'pw', 'data-action': 'never', text: t('password.never') }));
      btns.appendChild(h('button', { class: 'ov-btn primary', 'data-ov': 'pw', 'data-action': 'save', text: t('password.save') }));
    } else {
      btns.appendChild(h('button', { class: 'ov-btn ghost', 'data-ov': 'pw', 'data-action': 'dismiss', text: t('password.notNow') }));
      btns.appendChild(h('button', { class: 'ov-btn primary', 'data-ov': 'pw', 'data-action': 'save', text: mode === 'setup' ? t('password.setupSubmit') : t('password.unlockSubmit') }));
    }
    panel.appendChild(btns);
    return panel;
  }
  function submitPassword() {
    const o = S.ov; if (!o || o.kind !== 'password-save') return;
    const m = $('#pwMaster'), c = $('#pwConfirm');
    send({ cmd: 'pw:respond', action: 'save', master: m ? m.value : '', confirmMaster: c ? c.value : '' });
  }

  // ── Translate popup ───────────────────────────────────────────
  function buildTranslate(o) {
    const d = o.data || {};
    const targetName = t(`translate.lang.${d.target || ''}`);
    const panel = h('div', { class: 'ov-panel ov-tr' },
      h('div', { class: 'ov-head' },
        h('span', { class: 'ov-title', html: `${icon('translate', 16)}<span>${esc(t('translate.title'))}</span>` }),
        h('span', { class: 'tr-lang', text: targetName === `translate.lang.${d.target || ''}` ? String(d.target || '').toUpperCase() : targetName }),
        h('span', { class: 'spacer' }),
        h('button', { class: 'ov-ibtn', title: t('dialog.close'), 'data-ov': 'close', html: icon('x', 15) })
      )
    );
    const body = h('div', { class: 'tr-body' });
    if (d.loading) body.appendChild(h('div', { class: 'tr-loading' }, h('span', { class: 'spin' }), h('span', { text: t('translate.loading') })));
    else if (d.error) { body.appendChild(h('div', { class: 'tr-err', text: d.error })); }
    else { body.appendChild(h('div', { class: 'tr-text', text: d.translation || '' })); }
    if (d.fromSelection && d.source) body.appendChild(h('div', { class: 'tr-src', text: d.source, title: d.source }));
    panel.appendChild(body);
    panel.appendChild(h('div', { class: 'tr-foot' },
      h('span', { class: 'spacer' }),
      h('button', { class: 'ov-btn sm', 'data-ov': 'tr', 'data-action': 'copy', html: `${icon('copy', 13)}<span>${esc(t('translate.copy'))}</span>` }),
      h('button', { class: 'ov-btn sm ghost', 'data-ov': 'close', text: t('dialog.close') })
    ));
    return panel;
  }

  // ── HUD ───────────────────────────────────────────────────────
  function stopHud() {
    if (S.hudTimer) { clearInterval(S.hudTimer); S.hudTimer = null; }
    S.hudSample = null;
  }
  function pollHud() {
    if (!S.ov || S.ov.kind !== 'hud') return;
    call('monitor.sample', {}).then((res) => {
      if (!S.ov || S.ov.kind !== 'hud') return;
      if (res && res.sample) { S.hudSample = res.sample; render(); }
    });
  }
  function startHud() {
    if (S.hudTimer) return;
    pollHud();
    S.hudTimer = setInterval(pollHud, 1500);
  }
  function hudTile(label, value, sub, pct) {
    return h('div', { class: 'hud-tile' },
      h('div', { class: 'hud-tile-l', text: label }),
      h('div', { class: 'hud-tile-v', text: value }),
      (pct !== undefined && pct !== null) ? h('div', { class: 'hud-bar' }, h('i', { style: { width: `${Math.max(0, Math.min(100, Number(pct) || 0))}%` } })) : null,
      sub ? h('div', { class: 'hud-tile-s', text: sub }) : null
    );
  }
  function hudTabRow(tb) {
    const fav = safeFavicon(tb.favicon);
    let title = tb.title || '';
    if (!title) title = /^pelix:\/\/newtab/i.test(tb.url || '') ? t('nav.newtab') : (displayUrl(tb.url) || t('tabs.untitled'));
    const icHtml = fav ? `<img src="${esc(fav)}" alt="" draggable="false">` : icon(tb.asleep ? 'moon' : (tb.loading ? 'refresh' : 'globe'), 13);
    let badge = null;
    if (tb.muted) badge = h('span', { class: 'hud-tab-b', html: icon('volumeOff', 12) });
    else if (tb.audible) badge = h('span', { class: 'hud-tab-b', html: icon('volume', 12) });
    else if (tb.asleep) badge = h('span', { class: 'hud-tab-b', html: icon('moon', 12) });
    return h('button', {
      class: `hud-tab${tb.isActive ? ' active' : ''}${tb.asleep ? ' asleep' : ''}`, 'data-ov': 'hud', 'data-action': 'tab', 'data-id': tb.id, title
    },
      h('span', { class: `hud-tab-ic${fav ? ' fav' : ''}`, html: icHtml }),
      h('span', { class: 'hud-tab-t', text: title }),
      badge
    );
  }
  function buildHud(o) {
    const st = S.state || {};
    const sample = S.hudSample || st.hudMonitor || null;
    const sys = sample && sample.system;
    const gpu = sample && sample.gpu;
    const br = sample && sample.browser;
    const perf = st.perf || {}, game = st.game || {};
    const pid = perf.activeProfile || 'normal';
    const w = (o.rect && o.rect.width) || (o.size && o.size.width) || 400;
    const panel = h('div', { class: 'ov-panel ov-hud', style: { width: `${w}px` } });
    panel.appendChild(h('div', { class: 'hud-head' },
      h('span', { class: 'hud-brand', html: `${icon('game', 16)}<span>${esc(t('hud.title'))}</span>` }),
      h('span', { class: `hud-chip${pid === 'max' ? ' max' : ''}`, text: t(`perf.${pid}`) }),
      game.active ? h('span', { class: 'hud-chip game', text: t('hud.gameActive') }) : null,
      h('span', { class: 'spacer' }),
      h('button', { class: 'ov-ibtn', title: t('hud.close'), 'data-ov': 'hud', 'data-action': 'close', html: icon('x', 15) })
    ));
    const body = h('div', { class: 'hud-body' });
    if (!sample || sample.enabled === false) {
      body.appendChild(h('div', { class: 'hud-note', text: t('hud.monitorOff') }));
    } else {
      if (sample.error) body.appendChild(h('div', { class: 'hud-note err', text: t('hud.helperError', { code: sample.error }) }));
      if (!sys) {
        if (!sample.error) body.appendChild(h('div', { class: 'hud-note', text: t('hud.waiting') }));
      } else {
        const tiles = h('div', { class: 'hud-tiles' });
        tiles.appendChild(hudTile(t('hud.cpu'), `${Math.round(Number(sys.cpuPercent) || 0)}%`, '', sys.cpuPercent));
        tiles.appendChild(hudTile(t('hud.ram'), `${Math.round(Number(sys.ramUsedMb) || 0)} / ${Math.round(Number(sys.ramTotalMb) || 0)} ${t('hud.mb')}`, `${Math.round(Number(sys.ramPercent) || 0)}%`, sys.ramPercent));
        if (gpu) {
          const gval = (gpu.utilPercent === null || gpu.utilPercent === undefined) ? '—' : `${Math.round(Number(gpu.utilPercent) || 0)}%`;
          const gsub = [gpu.memTotalMb ? `${Math.round(Number(gpu.memUsedMb) || 0)}/${Math.round(Number(gpu.memTotalMb) || 0)} ${t('hud.mb')}` : '', (gpu.tempC !== null && gpu.tempC !== undefined) ? `${Math.round(Number(gpu.tempC))}°C` : ''].filter(Boolean).join(' · ');
          tiles.appendChild(hudTile(t('hud.gpu'), gval, gsub || (gpu.name || ''), gpu.utilPercent));
        } else {
          tiles.appendChild(hudTile(t('hud.gpu'), '—', t('hud.gpuUnavailable')));
        }
        tiles.appendChild(h('div', { class: 'hud-tile hud-net' },
          h('div', { class: 'hud-tile-l', text: t('hud.net') }),
          h('div', { class: 'hud-net-row' },
            h('span', { class: 'rx', text: `↓ ${PG.formatSpeed(sys.netRxBps || 0)}` }),
            h('span', { class: 'tx', text: `↑ ${PG.formatSpeed(sys.netTxBps || 0)}` })
          )
        ));
        body.appendChild(tiles);
      }
      if (br) {
        const tabs = br.tabs || {};
        body.appendChild(h('div', { class: 'hud-browser-row' },
          h('span', { class: 'hud-sys', text: t('hud.browserMem', { value: Math.round(Number(br.memoryMb) || 0) }) }),
          h('span', { class: 'hud-sys', text: t('hud.processes', { count: br.processes || 0 }) }),
          h('span', { class: 'hud-sys', text: t('hud.tabsCount', { total: tabs.total || 0, sleeping: tabs.sleeping || 0 }) })
        ));
      }
    }
    const music = st.music || {}, cur = music.current;
    if (cur && music.enabled !== false) {
      const artHtml = (cur.artwork && /^data:image\//.test(cur.artwork)) ? `<img src="${esc(cur.artwork)}" alt="">` : icon('music', 15);
      body.appendChild(h('div', { class: 'hud-music' },
        h('div', { class: 'hud-music-art', html: artHtml }),
        h('div', { class: 'hud-music-txt' },
          h('div', { class: 't', text: cur.title || t('music.unknownTitle') }),
          h('div', { class: 's', text: cur.artist || cur.album || '' })
        ),
        h('button', { class: 'ov-ibtn', title: t('music.prev'), 'data-ov': 'hud', 'data-action': 'music', 'data-music': 'prev', html: icon('prev', 14) }),
        h('button', { class: 'ov-ibtn play', title: t(cur.playing ? 'music.pause' : 'music.play'), 'data-ov': 'hud', 'data-action': 'music', 'data-music': 'playpause', html: icon(cur.playing ? 'pause' : 'play', 14) }),
        h('button', { class: 'ov-ibtn', title: t('music.next'), 'data-ov': 'hud', 'data-action': 'music', 'data-music': 'next', html: icon('next', 14) })
      ));
    }
    const wsId = st.workspaces && st.workspaces.activeId;
    const tabs = (st.tabs || []).filter((x) => !wsId || x.workspaceId === wsId);
    if (tabs.length) {
      body.appendChild(h('div', { class: 'hud-sec-t', text: t('hud.tabsSection') }));
      body.appendChild(h('div', { class: 'hud-tabs', 'data-scroll': 'hudTabs' }, tabs.map(hudTabRow)));
    }
    panel.appendChild(body);
    panel.appendChild(h('div', { class: 'hud-foot' },
      h('button', { class: `ov-btn sm${game.active ? ' primary' : ''}`, 'data-ov': 'hud', 'data-action': 'game', title: t('hud.gameHint'), html: `${icon('game', 14)}<span>${esc(game.active ? t('hud.gameOff') : t('hud.gameOn'))}</span>` }),
      h('button', { class: 'ov-btn sm', 'data-ov': 'hud', 'data-action': 'sleepBackground', title: t('hud.sleepHint'), html: `${icon('moon', 14)}<span>${esc(t('hud.sleep'))}</span>` }),
      h('button', { class: 'ov-btn sm', 'data-ov': 'hud', 'data-action': 'capture', title: t('hud.captureHint'), html: `${icon('camera', 14)}<span>${esc(t('hud.capture'))}</span>` }),
      h('span', { class: 'spacer' }),
      h('button', { class: 'ov-btn sm', 'data-ov': 'hud', 'data-action': 'openSettings', title: t('hud.settingsHint'), html: icon('settings', 14) })
    ));
    return panel;
  }

  // ── Splitter ──────────────────────────────────────────────────
  function buildSplitter() {
    const el = h('div', { class: 'ov-split', id: 'splitterArea' }, h('span', { class: 'ov-split-grip' }));
    return el;
  }
  function bindSplitter() {
    root.addEventListener('pointerdown', (e) => {
      if (!S.ov || S.ov.kind !== 'splitter') return;
      e.preventDefault();
      S.splitDrag = true;
      try { root.setPointerCapture(e.pointerId); } catch (_) {}
      send({ cmd: 'split:move', clientX: e.clientX });
    });
    root.addEventListener('pointermove', (e) => {
      if (!S.splitDrag) return;
      send({ cmd: 'split:move', clientX: e.clientX });
    });
    const end = (e) => {
      if (!S.splitDrag) return;
      S.splitDrag = false;
      try { root.releasePointerCapture(e.pointerId); } catch (_) {}
      send({ cmd: 'split:end' });
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
  }

  // ── Overlay events ────────────────────────────────────────────
  function focusPrimary() {
    const o = S.ov; if (!o) return;
    const focusEl = (el, select) => { if (!el) return; try { el.focus(); if (select && el.select) el.select(); } catch (_) {} };
    switch (o.kind) {
      case 'confirm': {
        const d = o.data || {};
        focusEl($(`[data-ov="confirm"][data-val="${d.danger ? '0' : '1'}"]`));
        break;
      }
      case 'prompt': focusEl($('#promptInput'), true); break;
      case 'password-save': {
        const m = ($('#pwMaster') || $('#pwConfirm'));
        if (m) focusEl(m); else focusEl($('.ov-btn.primary'));
        break;
      }
      case 'permission': focusEl($('[data-ov="perm"][data-allow="1"]')); break;
      default: break;
    }
  }
  function onShow(msg) {
    if (!msg || msg.type !== 'overlay:show') return;
    const prev = S.ov;
    const same = prev && prev.id === msg.id && prev.kind === msg.kind;
    if (same && msg.kind === 'password-save') {
      S.ov = { ...prev, data: msg.data || {} };
      const err = $('#pwError');
      if (err) { err.textContent = (msg.data && msg.data.error) || ''; err.hidden = !(msg.data && msg.data.error); scheduleFit(); }
      return;
    }
    if (same && msg.kind === 'suggestions') {
      S.ov = { ...prev, data: msg.data || {}, rect: msg.rect || prev.rect, size: msg.size || prev.size };
      render();
      return;
    }
    S.ov = { id: msg.id, kind: msg.kind, modal: !!msg.modal, rect: msg.rect, size: msg.size, anchor: msg.anchor, data: msg.data || {} };
    S.lastResize = ''; S.menuOpenSub = ''; S.menuActive = -1; S.rows = []; S.splitDrag = false;
    S.sugIndex = Math.max(0, Number(S.ov.data && S.ov.data.activeIndex) || 0);
    stopHud();
    if (S.ov.kind === 'hud') startHud();
    render();
    focusPrimary();
  }
  function onData(msg) {
    if (!msg || msg.type !== 'overlay:data') return;
    if (!S.ov || msg.id !== S.ov.id) return;
    if (msg.kind !== 'downloads' && msg.kind !== 'extensions' && msg.kind !== 'setup') return;
    S.ov.data = msg.data || {};
    render();
  }
  function onRect(msg) {
    if (!msg || msg.type !== 'overlay:rect') return;
    if (!S.ov || msg.id !== S.ov.id) return;
    S.ov.rect = msg.rect || S.ov.rect;
    if (S.ov.kind !== 'splitter') {
      const panel = $('.ov-panel');
      if (panel && S.ov.rect && S.ov.rect.width) {
        // Update width before measuring so text wraps to the real viewport width.
        const w = S.ov.kind === 'hud' ? S.ov.rect.width : Math.min((S.ov.size && S.ov.size.width) || 360, S.ov.rect.width);
        panel.style.width = `${Math.round(w)}px`;
      }
      scheduleFit();
    }
  }
  function loadDict(lang) {
    if (!lang || lang === S.lang || S.langLoading) return;
    S.langLoading = true;
    call('i18n.dict', { lang }).then((d) => {
      S.langLoading = false;
      if (d && d.dict) { PG.setDict(d.dict, d.lang || lang); S.lang = d.lang || lang; S.lastResize = ''; if (S.ov) { render(); focusPrimary(); } }
    });
  }
  function onState(st) {
    if (!st) return;
    S.state = st;
    applyTheme(st.settings, st.media && st.media.cursors);
    const lang = st.settings && st.settings.language;
    if (lang && lang !== S.lang) loadDict(lang);
    const open = st.overlayOpen;
    if (S.ov && S.ov.kind === 'hud') {
      if (!open || open.kind !== 'hud') { stopHud(); return; }
      render();
    } else if (S.ov && !open) {
      stopHud();
    } else if (S.ov && open && open.kind === S.ov.kind && S.ov.kind === 'password-save' && S.ov.data && S.ov.data.mode) {
      // Keep the password dialog's live state fresh without resetting form fields.
    }
  }
  function onEvent(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'overlay:show') onShow(msg);
    else if (msg.type === 'overlay:data') onData(msg);
    else if (msg.type === 'overlay:rect') onRect(msg);
    else if (msg.type === 'state') onState(msg.state);
  }

  // ── Input handling ────────────────────────────────────────────
  function onRootClick(e) {
    const o = S.ov; if (!o) return;
    const target = e.target instanceof Element ? e.target : null; if (!target) return;
    if (o.kind === 'suggestions') {
      const row = target.closest('.sug-row');
      if (row) pickSug(Number(row.getAttribute('data-sug')));
      return;
    }
    if (o.kind === 'menu') {
      const row = target.closest('.menu-row');
      if (!row) return;
      const r = S.rows[Number(row.getAttribute('data-row'))];
      if (!menuSelectable(r)) return;
      if (Array.isArray(r.item.submenu) && r.item.submenu.length) {
        if (S.menuOpenSub === r.item.id) closeSubmenu(); else openSubmenu(r.item.id, false);
      } else send({ cmd: 'menu:select', itemId: r.item.id });
      return;
    }
    const el = target.closest('[data-ov]'); if (!el) return;
    const kind = el.getAttribute('data-ov');
    const action = el.getAttribute('data-action') || '';
    const id = el.getAttribute('data-id') || '';
    switch (kind) {
      case 'close': send({ cmd: 'close' }); break;
      case 'confirm': send({ cmd: 'confirm', value: el.getAttribute('data-val') === '1' }); break;
      case 'prompt': if (el.getAttribute('data-val') === '1') submitPrompt(); else send({ cmd: 'prompt', value: null }); break;
      case 'perm': respondPermission(el.getAttribute('data-allow') === '1'); break;
      case 'pw':
        if (action === 'save') submitPassword();
        else send({ cmd: 'pw:respond', action: action === 'never' ? 'never' : 'dismiss' });
        break;
      case 'st-set': {
        let patch = null;
        try { patch = JSON.parse(el.getAttribute('data-patch') || 'null'); } catch (_) { patch = null; }
        if (patch && typeof patch === 'object') send({ cmd: 'setup:apply', patch });
        break;
      }
      case 'st-settings': send({ cmd: 'setup:openSettings' }); break;
      case 'dl': send({ cmd: 'download:cmd', action, id }); break;
      case 'ext': send({ cmd: 'ext:cmd', action, id }); break;
      case 'tr': send({ cmd: 'translate:cmd', action }); break;
      case 'hud': {
        if (action === 'music') send({ cmd: 'hud:cmd', action: 'music', music: el.getAttribute('data-music') });
        else if (action === 'tab') send({ cmd: 'hud:cmd', action: 'tab', id });
        else send({ cmd: 'hud:cmd', action });
        break;
      }
      default: break;
    }
  }
  function onRootMouseDown(e) {
    const target = e.target instanceof Element ? e.target : null; if (!target) return;
    if (S.ov && S.ov.kind === 'suggestions' && target.closest('.sug-row')) {
      // Keep keyboard focus in the omnibox; the click itself selects the row.
      e.preventDefault();
    }
  }
  function onRootMouseMove(e) {
    const o = S.ov; if (!o) return;
    const target = e.target instanceof Element ? e.target : null; if (!target) return;
    if (o.kind === 'suggestions') {
      const row = target.closest('.sug-row');
      if (row) highlightSug(Number(row.getAttribute('data-sug')));
    } else if (o.kind === 'menu') {
      const row = target.closest('.menu-row');
      if (row) {
        const i = Number(row.getAttribute('data-row'));
        if (i !== S.menuActive && menuSelectable(S.rows[i])) setMenuActive(i);
      }
    }
  }
  function onRootChange(e) {
    const target = e.target;
    if (target && target.matches && target.matches('input[data-ext-priv]')) {
      send({ cmd: 'ext:cmd', action: 'setPrivate', id: target.getAttribute('data-ext-priv'), value: !!target.checked });
    }
  }
  function onKeyDown(e) {
    const o = S.ov; if (!o) return;
    const key = e.key;
    const target = e.target;
    const inField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
    switch (o.kind) {
      case 'suggestions': {
        const items = (o.data && o.data.items) || [];
        if (!items.length) break;
        if (key === 'ArrowDown') { e.preventDefault(); S.sugIndex = (S.sugIndex + 1) % items.length; call('omnibox.highlight', { index: S.sugIndex }); }
        else if (key === 'ArrowUp') { e.preventDefault(); S.sugIndex = (S.sugIndex - 1 + items.length) % items.length; call('omnibox.highlight', { index: S.sugIndex }); }
        else if (key === 'Enter') { e.preventDefault(); pickSug(S.sugIndex); }
        else if (key === 'Escape') { e.preventDefault(); send({ cmd: 'close' }); }
        break;
      }
      case 'menu': {
        if (key === 'ArrowDown') { e.preventDefault(); moveMenu(1); }
        else if (key === 'ArrowUp') { e.preventDefault(); moveMenu(-1); }
        else if (key === 'Home') { e.preventDefault(); S.menuActive = -1; moveMenu(1); }
        else if (key === 'End') { e.preventDefault(); S.menuActive = -1; moveMenu(-1); }
        else if (key === 'ArrowRight') { const r = S.rows[S.menuActive]; if (r && r.item && Array.isArray(r.item.submenu) && r.item.submenu.length) { e.preventDefault(); if (S.menuOpenSub !== r.item.id) openSubmenu(r.item.id, true); } }
        else if (key === 'ArrowLeft') { if (S.menuOpenSub) { e.preventDefault(); closeSubmenu(); } }
        else if (key === 'Enter' || key === ' ') { e.preventDefault(); activateMenu(); }
        else if (key === 'Escape' || key === 'Tab') { e.preventDefault(); send({ cmd: 'close' }); }
        break;
      }
      case 'confirm': {
        if (key === 'Escape') { e.preventDefault(); send({ cmd: 'confirm', value: false }); }
        else if (key === 'Enter') {
          e.preventDefault();
          const aid = document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute('data-val') : null;
          send({ cmd: 'confirm', value: aid === '0' ? false : true });
        }
        break;
      }
      case 'prompt': {
        if (key === 'Escape') { e.preventDefault(); send({ cmd: 'prompt', value: null }); }
        else if (key === 'Enter') {
          const d = o.data || {};
          if (target && target.tagName === 'BUTTON') break;
          if (d.multiline && !(e.ctrlKey || e.metaKey)) break;
          e.preventDefault(); submitPrompt();
        }
        break;
      }
      case 'permission': {
        if (key === 'Escape') { e.preventDefault(); respondPermission(false); }
        else if (key === 'Enter') {
          if (target && target.tagName === 'BUTTON') break;
          e.preventDefault(); respondPermission(true);
        }
        break;
      }
      case 'password-save': {
        if (key === 'Escape') { e.preventDefault(); send({ cmd: 'pw:respond', action: 'dismiss' }); }
        else if (key === 'Enter' && inField) { e.preventDefault(); submitPassword(); }
        break;
      }
      case 'translate': case 'downloads': case 'extensions': case 'setup': {
        if (key === 'Escape') { e.preventDefault(); send({ cmd: 'close' }); }
        break;
      }
      case 'hud': {
        if (key === 'Escape') { e.preventDefault(); send({ cmd: 'hud:cmd', action: 'close' }); }
        break;
      }
      default: break;
    }
  }

  // ── Boot ──────────────────────────────────────────────────────
  async function init() {
    root.addEventListener('click', onRootClick);
    root.addEventListener('mousedown', onRootMouseDown);
    root.addEventListener('mousemove', onRootMouseMove);
    root.addEventListener('change', onRootChange);
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopHud(); });
    bindSplitter();
    if (!api) { root.textContent = 'Bridge unavailable'; return; }
    api.onEvent(onEvent);
    const [d, st] = await Promise.all([call('i18n.dict', {}), call('state.get', {})]);
    if (d && d.dict) { PG.setDict(d.dict, d.lang || 'ru'); S.lang = d.lang || 'ru'; }
    if (st && st.state) { S.state = st.state; applyTheme(st.state.settings, st.state.media && st.state.media.cursors); }
    // Catch up if an overlay was opened before this view finished loading.
    const cur = await call('overlay.get', {});
    if (cur && cur.ok && cur.overlay) onShow(cur.overlay);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
