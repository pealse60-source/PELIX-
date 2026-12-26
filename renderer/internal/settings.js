/* PELIX — settings page: hash-routed sections for every browser module. */
(function () {
  'use strict';
  const { h, t, esc, icon, clear, call, btn, ibtn, setting, toggleRow, selectRow, inputRow, rangeRow, colorRow, promptForm, toast, errToast } = window.PU;
  const PG = window.PG;
  const $ = (id) => document.getElementById(id);

  // ── Static data ───────────────────────────────────────────────
  const SECTIONS = [
    { id: 'appearance', icon: 'palette' },
    { id: 'layout', icon: 'layout' },
    { id: 'start', icon: 'home' },
    { id: 'modules', icon: 'grid' },
    { id: 'privacy', icon: 'shield' },
    { id: 'downloads', icon: 'download' },
    { id: 'startup', icon: 'power' },
    { id: 'performance', icon: 'activity' },
    { id: 'game', icon: 'game' },
    { id: 'hotkeys', icon: 'keyboard' },
    { id: 'passwords', icon: 'key' },
    { id: 'backups', icon: 'database' },
    { id: 'profiles', icon: 'users' },
    { id: 'extensions', icon: 'puzzle' },
    { id: 'updates', icon: 'refresh' },
    { id: 'language', icon: 'globe' },
    { id: 'about', icon: 'info' }
  ];
  const BUILTIN_WALLPAPERS = [
    { id: 'crimson-abyss', key: 'settings.wp.crimsonAbyss' },
    { id: 'carbon-pulse', key: 'settings.wp.carbonPulse' },
    { id: 'ember-horizon', key: 'settings.wp.emberHorizon' },
    { id: 'graphite-grid', key: 'settings.wp.graphiteGrid' }
  ];
  // Presets and accent swatches are shared with the Easy Setup overlay (renderer/shared/gx-presets.js).
  const GXP = window.PGPresets;
  const PRESETS = GXP.PRESETS;
  const ACCENTS = GXP.ACCENTS;
  const CURSORS = window.PGCursors;
  const TM = window.PGToolbar;
  const NM = window.PGNewtab;
  const DEFAULT_TILES = [
    { id: 'tile-github', title: 'GitHub', url: 'https://github.com/', icon: '', size: 'm' },
    { id: 'tile-youtube', title: 'YouTube', url: 'https://www.youtube.com/', icon: '', size: 'm' },
    { id: 'tile-wikipedia', title: 'Wikipedia', url: 'https://ru.wikipedia.org/', icon: '', size: 'm' },
    { id: 'tile-habr', title: 'Habr', url: 'https://habr.com/', icon: '', size: 'm' },
    { id: 'tile-vk', title: 'VK', url: 'https://vk.com/', icon: '', size: 'm' },
    { id: 'tile-yandex', title: 'Яндекс', url: 'https://ya.ru/', icon: '', size: 'm' },
    { id: 'tile-telegram', title: 'Telegram', url: 'https://web.telegram.org/', icon: '', size: 'm' },
    { id: 'tile-gmail', title: 'Gmail', url: 'https://mail.google.com/', icon: '', size: 'm' },
    { id: 'tile-twitch', title: 'Twitch', url: 'https://www.twitch.tv/', icon: '', size: 'm' },
    { id: 'tile-ozon', title: 'Ozon', url: 'https://www.ozon.ru/', icon: '', size: 'm' },
    { id: 'tile-pikabu', title: 'Pikabu', url: 'https://pikabu.ru/', icon: '', size: 'm' }
  ];
  const MODULES = ['wallpaper', 'animations', 'music', 'monitor', 'gameMode', 'weather', 'effects', 'translator', 'sounds', 'notifications'];
  const LIVE_WALLS = ['eclipse', 'mist', 'grid', 'ash'];
  const VIDEO_RE = /\.(mp4|webm|m4v)$/i;
  const SOUND_GROUPS = ['interface', 'tabs', 'notifications', 'downloads', 'errors', 'game'];
  const SOUND_EVENTS = ['click', 'toggleOn', 'toggleOff', 'tab', 'notify', 'downloadDone', 'error', 'gameOn', 'gameOff'];
  const PROFILES = ['max', 'balanced', 'normal', 'custom'];
  const HOTKEY_GROUPS = ['tabs', 'window', 'navigation', 'tools', 'layout'];
  const PROFILE_COLORS = ['#ff2a3d', '#ff7a1a', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6'];

  const S = {
    state: null, section: '', body: null, nav: null, capture: null, captureBusy: false, pending: false, renderTimer: null,
    ext: null, backups: null, profiles: null, upd: null, busy: {}, wlInput: '', extLoadError: '',
    livePreviews: [], liveObs: null, liveSync: null,
    tbSel: '', tbDrag: null
  };

  // ── Small helpers ─────────────────────────────────────────────
  const cur = () => (S.state && S.state.settings) || {};
  function mut(path, value) {
    if (!S.state) return;
    const parts = path.split('.'); let o = S.state.settings || (S.state.settings = {});
    for (let i = 0; i < parts.length - 1; i++) { if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = {}; o = o[parts[i]]; }
    o[parts[parts.length - 1]] = value;
  }
  async function sv(path, value) {
    const r = await call('settings.set', { path, value });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return false; }
    mut(path, value);
    return true;
  }
  async function refreshState() {
    const r = await call('state.get');
    if (r && r.ok && r.state) { S.state = r.state; PG.state = r.state; updateLine(); scheduleRender(); }
  }
  function updateLine() {
    const el = $('setProfileLine'); const st = S.state; if (!el || !st) return;
    el.textContent = `PELIX ${st.app.version} · ${t('settings.profileLine', { name: st.profile.name })}`;
  }
  function normUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
    try { const u = new URL(s); if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''; if (!u.hostname || !u.hostname.includes('.')) return ''; return u.toString(); } catch (_) { return ''; }
  }

  // ── Re-render scheduling (keeps focus while typing, scroll position preserved) ──
  function isEditing() {
    const ae = document.activeElement;
    if (!ae || !S.body || !S.body.contains(ae)) return false;
    if (ae.tagName === 'TEXTAREA') return true;
    if (ae.tagName === 'INPUT') return ['text', 'number', 'search', 'url', 'password', 'email', 'color', 'tel'].includes(String(ae.type || 'text').toLowerCase());
    if (ae.tagName === 'SELECT') return true;
    return false;
  }
  function requestRender(force) {
    if (!force && isEditing()) { S.pending = true; return; }
    S.pending = false;
    if (S.renderTimer) { clearTimeout(S.renderTimer); S.renderTimer = null; }
    render();
  }
  function scheduleRender() {
    if (isEditing()) { S.pending = true; return; }
    if (S.renderTimer) return;
    S.renderTimer = setTimeout(() => { S.renderTimer = null; if (isEditing()) { S.pending = true; return; } render(); }, 70);
  }
  document.addEventListener('focusout', () => { setTimeout(() => { if (S.pending && !isEditing()) requestRender(true); }, 0); });

  // ── Section switching ─────────────────────────────────────────
  function sectionFromHash() {
    const raw = String(location.hash || '').replace(/^#\/?/, '').split(/[?&]/)[0];
    return SECTIONS.some((s) => s.id === raw) ? raw : 'appearance';
  }
  function showSection(id) {
    if (!SECTIONS.some((s) => s.id === id)) id = 'appearance';
    if (S.capture) stopCapture(false);
    S.section = id;
    if (location.hash !== `#${id}`) { try { history.replaceState(null, '', `#${id}`); } catch (_) { location.hash = id; } }
    render();
    window.scrollTo(0, 0);
    ensureLoaded(id);
  }
  window.addEventListener('hashchange', () => { const id = sectionFromHash(); if (id !== S.section) showSection(id); });

  async function ensureLoaded(sec) {
    try {
      if (sec === 'extensions' && !S.ext) {
        const r = await call('extensions.list'); if (r && r.ok) { S.ext = r; S.extLoadError = ''; } else if (r) S.extLoadError = r.error || t('toast.actionFailed');
        if (S.section === sec) requestRender(false);
      } else if (sec === 'backups' && !S.backups) {
        const r = await call('backups.list'); if (r && r.ok) S.backups = { backups: r.backups || [], settings: r.settings || {} };
        if (S.section === sec) requestRender(false);
      } else if (sec === 'profiles' && !S.profiles) {
        const r = await call('profiles.list'); if (r && r.ok) S.profiles = { profiles: r.profiles || [], activeId: r.activeId || '' };
        if (S.section === sec) requestRender(false);
      }
    } catch (_) { /* ignore */ }
  }

  // ── Appearance ────────────────────────────────────────────────
  function presetMatches(p) { return GXP.matchPreset(cur().theme, p); }
  async function applyPreset(p) {
    // A preset is a full look: palette + chrome shape (tabs, density, radius, glow, blur) + optional wallpaper.
    const patch = GXP.presetPatch(p);
    for (const k of Object.keys(patch)) await sv(k, patch[k]);
  }

  // ── My themes: save the current look, re-apply it later, export/import .pelix-theme.json ──
  const THEME_ERR = {
    invalid_name: 'settings.themeLib.errName', limit_reached: 'settings.themeLib.errLimit',
    too_large: 'settings.themeLib.errLarge', invalid_json: 'settings.themeLib.errJson',
    invalid_format: 'settings.themeLib.errFormat', unsupported_version: 'settings.themeLib.errVersion',
    empty_theme: 'settings.themeLib.errEmpty', read_failed: 'settings.themeLib.errRead', not_found: 'settings.themeLib.errNotFound'
  };
  function themeErr(r) { toast(r && THEME_ERR[r.error] ? t(THEME_ERR[r.error]) : ((r && r.error) || t('toast.actionFailed')), 'error'); }
  function savedThemes() { const p = cur().personalization || {}; return Array.isArray(p.customThemes) ? p.customThemes : []; }
  async function saveCurrentTheme() {
    const list = savedThemes();
    const res = await promptForm({
      title: t('settings.themeLib.saveTitle'), submitLabel: t('settings.themeLib.save'),
      fields: [{ name: 'name', label: t('settings.themeLib.nameLabel'), value: `PELIX ${list.length + 1}`, placeholder: t('settings.themeLib.namePlaceholder'), maxLength: 40 }]
    });
    if (!res) return;
    const name = String(res.name || '').trim();
    if (!name) { toast(t('settings.themeLib.errName'), 'error'); return; }
    const r = await call('theme.save', { name });
    if (!r || !r.ok) { themeErr(r); return; }
    toast(t('settings.themeLib.saved', { name: r.item.name }), 'ok');
    await refreshState(); requestRender(true);
  }
  async function applySavedTheme(item) {
    const r = await call('theme.apply', { id: item.id });
    if (!r || !r.ok) { themeErr(r); return; }
    toast(t('settings.themeLib.applied', { name: item.name }), 'ok');
    await refreshState(); requestRender(true);
  }
  async function removeSavedTheme(item) {
    const ok = await PG.confirmDialog({ title: t('settings.themeLib.remove'), message: t('settings.themeLib.removeConfirm', { name: item.name }), confirmLabel: t('settings.themeLib.remove'), danger: true });
    if (!ok) return;
    const r = await call('theme.remove', { id: item.id });
    if (!r || !r.ok) { themeErr(r); return; }
    await refreshState(); requestRender(true);
  }
  async function exportSavedTheme(item) {
    const r = await call('theme.export', { id: item.id });
    if (!r || !r.ok) { themeErr(r); return; }
    if (r.canceled) return;
    toast(t('settings.themeLib.exported', { name: item.name }), 'ok');
  }
  async function importTheme() {
    const r = await call('theme.import');
    if (!r || !r.ok) { themeErr(r); return; }
    if (r.canceled) return;
    toast(t('settings.themeLib.imported', { name: r.item.name }), 'ok');
    await refreshState(); requestRender(true);
  }
  function themeLibraryCard() {
    const card = PU.card({ title: t('settings.themeLib.title'), icon: 'bookmark', desc: t('settings.themeLib.desc') });
    const list = savedThemes();
    const grid = h('div', { class: 'preset-grid saved-grid' });
    for (const item of list) {
      const th = item.theme || {};
      const bars = h('div', { class: 'bars' }, [th.bg, th.surface, th.surface2, th.accent, th.accent2].map((c) => h('span', { style: { background: c || 'transparent' } })));
      grid.appendChild(h('div', {
        class: 'preset saved-theme', role: 'button', tabindex: '0', title: t('settings.themeLib.applyTitle', { name: item.name }),
        onClick: () => applySavedTheme(item),
        onKeydown: (e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); applySavedTheme(item); } }
      },
      bars,
      h('div', { class: 'saved-row' },
        h('span', { class: 'nm grow', text: item.name }),
        h('button', { class: 'icon-btn', type: 'button', title: t('settings.themeLib.export'), 'aria-label': t('settings.themeLib.export'), html: PG.icon('download', 13), onClick: (e) => { e.stopPropagation(); exportSavedTheme(item); } }),
        h('button', { class: 'icon-btn danger', type: 'button', title: t('settings.themeLib.remove'), 'aria-label': t('settings.themeLib.remove'), html: PG.icon('trash', 13), onClick: (e) => { e.stopPropagation(); removeSavedTheme(item); } })
      )));
    }
    grid.appendChild(h('button', { class: 'media-add', type: 'button', onClick: saveCurrentTheme }, icon('plus', 22), h('span', { text: t('settings.themeLib.save') })));
    card.appendChild(grid);
    card.appendChild(h('div', { class: 'setting-actions mt12' },
      btn(t('settings.themeLib.import'), 'sm', importTheme, 'upload'),
      h('span', { class: 'note', text: t('settings.themeLib.exportHint') })));
    return card;
  }

  // ── Cursor theme: system, built-in neon pointers, or an imported .cur/.ani/.png from <profile>/media/cursors ──
  async function importCursor() {
    const r = await call('media.import', { kind: 'cursors' });
    if (!r || !r.ok) { errToast(r); return; }
    if (r.canceled) return;
    const imported = r.imported || [], skipped = r.skipped || [];
    if (imported.length) {
      toast(t('settings.cursorImported', { n: imported.length }), 'ok');
      await sv('personalization.cursor', imported[imported.length - 1].file);
    } else if (skipped.length) toast(t('settings.cursorImportNone'), 'error');
    await refreshState(); requestRender(true);
  }
  function cursorCard(st, s) {
    const p = s.personalization || {};
    const curId = typeof p.cursor === 'string' && p.cursor ? p.cursor : 'system';
    const card = PU.card({ title: t('settings.cursor'), icon: 'mouse', desc: t('settings.cursorDesc') });
    const grid = h('div', { class: 'cursor-grid' });
    const pick = async (id) => { if (await sv('personalization.cursor', id)) requestRender(false); };
    const item = (id, label, style, ic, extra, preview) => h('div', {
      class: `cursor-card${curId === id ? ' active' : ''}`, role: 'button', tabindex: '0', title: label,
      onClick: () => pick(id),
      onKeydown: (e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(id); } }
    },
    h('span', { class: 'cursor-prev', style: style || {} }, preview || (ic ? h('span', { html: PG.icon(ic, 22) }) : null)),
    h('span', { class: 'cap' }, h('span', { class: 'grow', text: label }), curId === id ? icon('check', 14) : null),
    extra || null);

    grid.appendChild(item('system', t('settings.cursors.system'), null, 'mouse'));
    const builtin = CURSORS ? CURSORS.BUILTIN : [];
    for (const b of builtin) {
      // Each built-in tile shows its actual pointer glyph; hovering the tile applies the real cursor.
      const hover = CURSORS.cssValue(b);
      grid.appendChild(item(b.id, t(b.key), hover ? { cursor: hover } : null, null, null,
        h('img', { class: 'cursor-svg cursor-svg-lg', src: CURSORS.dataUri(b), alt: '', draggable: 'false' })));
    }
    const custom = (st.media && st.media.cursors) || [];
    for (const m of custom) {
      const url = String(m.url || '').replace(/"/g, '%22');
      const isPng = /\.png$/i.test(m.file || '');
      grid.appendChild(item(m.file, m.name,
        { cursor: `url("${url}") 4 4, default`, backgroundImage: isPng ? `url("${url}")` : null, backgroundSize: '34px 34px', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' },
        isPng ? null : 'mouse',
        h('button', { class: 'rm', type: 'button', title: t('settings.cursorRemove'), 'aria-label': t('settings.cursorRemove'), html: PG.icon('trash', 13), onClick: async (e) => {
          e.stopPropagation();
          const ok = await PG.confirmDialog({ title: t('settings.cursorRemove'), message: t('settings.cursorRemoveConfirm', { name: m.name }), confirmLabel: t('settings.cursorRemove'), danger: true });
          if (!ok) return;
          const r = await call('media.remove', { kind: 'cursors', file: m.file });
          if (!r || !r.ok) { errToast(r); return; }
          if (curId === m.file) await sv('personalization.cursor', 'system');
          await refreshState(); requestRender(true);
        } })));
    }
    card.appendChild(grid);
    if (builtin.length) {
      // Static hint strip under the grid; the tiles themselves preview the real pointer on hover.
      const previews = CURSORS ? builtin.map((b) => h('img', { class: 'cursor-svg', src: CURSORS.dataUri(b), alt: '', title: t(b.key), draggable: 'false' })) : [];
      card.appendChild(h('div', { class: 'cursor-hint' }, h('span', { class: 'note', text: t('settings.cursorHoverHint') }), ...previews));
    }
    card.appendChild(h('div', { class: 'setting-actions mt12' },
      btn(t('settings.cursorImport'), 'sm', importCursor, 'upload'),
      btn(t('settings.cursorOpenFolder'), 'sm', async () => { await call('media.openFolder', { kind: 'cursors' }); }, 'folder')));
    card.appendChild(h('div', { class: 'note mt12', text: t('settings.cursorImportHint') }));
    return card;
  }
  function themePreview() {
    const th = cur().theme || {};
    const accent = th.accent || '#ff2a3d';
    const box = h('div', { class: 'theme-preview' });
    box.style.background = th.bg || '#07070a';
    box.appendChild(h('div', { class: 'tp-bar', style: { background: th.surface || '#111015' } },
      h('span', { class: 'tp-dot', style: { background: accent } }),
      h('span', { class: 'tp-dot', style: { background: th.accent2 || '#ff6372' } }),
      h('span', { class: 'tp-dot', style: { background: th.muted || '#9f959b' } }),
      h('span', { style: { marginLeft: '6px', flex: '1 1 auto', height: '16px', borderRadius: '8px', background: th.surface2 || '#1a1820' } })
    ));
    box.appendChild(h('div', { class: 'tp-body' },
      h('span', { class: 'tp-pill', style: { background: `linear-gradient(135deg, ${accent}, ${th.accent2 || '#ff6372'})`, color: '#fff', boxShadow: `0 6px 22px ${PG.hexToRgba(th.glow || accent, 0.45)}` }, text: t('settings.previewText') })
    ));
    return box;
  }
  function wallpaperCard(st, s) {
    const sp = s.startPage || {}; const w = sp.wallpaper || {};
    const enabled = !!(s.modules && s.modules.wallpaper);
    const card = PU.card({ title: t('settings.wallpaper'), icon: 'image', desc: t('settings.wallpaperDesc') });
    if (!enabled) card.appendChild(h('div', { class: 'banner warn', html: `${PG.icon('info', 16)}<span class="grow">${esc(t('settings.wallpaperModuleOff'))}</span>` }));
    const curType = w.type || 'builtin'; const curVal = w.value || '';
    const pick = async (type, value) => { await sv('startPage.wallpaper.type', type); if (value !== undefined) await sv('startPage.wallpaper.value', value); scheduleRender(); };
    const grid = h('div', { class: 'media-grid' });
    grid.appendChild(h('button', { class: `media-card${curType === 'none' ? ' active' : ''}`, type: 'button', title: t('settings.wpNone'), onClick: () => pick('none') },
      h('span', { class: 'thumb', style: { display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, var(--bg), var(--surface2))' }, html: PG.icon('image', 24) }),
      h('span', { class: 'cap' }, h('span', { class: 'grow', text: t('settings.wpNone') }), curType === 'none' ? icon('check', 14) : null)
    ));
    for (const b of BUILTIN_WALLPAPERS) {
      const active = curType === 'builtin' && curVal === b.id;
      grid.appendChild(h('button', { class: `media-card${active ? ' active' : ''}`, type: 'button', onClick: () => pick('builtin', b.id) },
        h('span', { class: 'thumb', style: { backgroundImage: `url("pelix://assets/wallpapers/thumbs/${b.id}.png")` } }),
        h('span', { class: 'cap' }, h('span', { class: 'grow', text: t(b.key) }), active ? icon('check', 14) : null)
      ));
    }
    const custom = (st.media && st.media.wallpapers) || [];
    for (const m of custom) {
      const active = curType === 'custom' && curVal === m.file;
      const isVid = VIDEO_RE.test(m.file || '');
      const thumb = isVid
        ? h('span', { class: 'thumb wp-vid-thumb' }, h('video', { src: m.url, muted: true, loop: true, autoplay: true, playsinline: true, preload: 'metadata', 'aria-hidden': 'true' }), h('span', { class: 'wp-live-badge static', text: 'VIDEO' }))
        : h('span', { class: 'thumb', style: { backgroundImage: `url("${String(m.url).replace(/"/g, '%22')}")` } });
      grid.appendChild(h('div', { class: `media-card${active ? ' active' : ''}`, role: 'button', tabindex: '0', title: m.name, onClick: () => pick('custom', m.file) },
        thumb,
        h('span', { class: 'cap' }, h('span', { class: 'grow', text: m.name }), active ? icon('check', 14) : null),
        h('button', { class: 'rm', type: 'button', title: t('settings.wpRemove'), 'aria-label': t('settings.wpRemove'), html: PG.icon('trash', 13), onClick: async (e) => {
          e.stopPropagation();
          const ok = await PG.confirmDialog({ title: t('settings.wpRemove'), message: t('settings.wpRemoveConfirm', { name: m.name }), confirmLabel: t('settings.wpRemove'), danger: true });
          if (!ok) return;
          const r = await call('media.remove', { kind: 'wallpapers', file: m.file });
          if (!r || !r.ok) { errToast(r); return; }
          const ww = cur().startPage && cur().startPage.wallpaper ? cur().startPage.wallpaper : {};
          if (ww.type === 'custom' && ww.value === m.file) await sv('startPage.wallpaper.type', 'none');
          await refreshState();
        } })
      ));
    }
    grid.appendChild(h('button', { class: 'media-add', type: 'button', onClick: importWallpaper }, icon('upload', 22), h('span', { text: t('settings.wpImport') })));
    card.appendChild(grid);
    card.appendChild(h('div', { class: 'note mt12', text: t('settings.wpImportHint') }));
    // Live Canvas wallpapers: animated previews rendered by PGLiveWall, FPS selector below the gallery.
    const liveHead = h('div', { class: 'wp-live-head' },
      h('div', { class: 'wp-live-title' }, h('span', { class: 'wp-live-badge static', text: t('settings.liveBadge') }), h('span', { text: t('settings.liveWallpapers') })),
      h('div', { class: 'note', text: t('settings.liveWallpapersDesc') })
    );
    card.appendChild(liveHead);
    const liveGrid = h('div', { class: 'media-grid wp-live-grid' });
    for (const id of LIVE_WALLS) {
      const active = curType === 'live' && curVal === id;
      const nm = t(`settings.wpLive.${id}`);
      liveGrid.appendChild(h('button', { class: `media-card live${active ? ' active' : ''}`, type: 'button', title: nm, onClick: () => pick('live', id) },
        h('span', { class: 'thumb wp-live-thumb' }, h('canvas', { class: 'wp-live-cv', 'data-live-scene': id }),
          h('span', { class: 'wp-live-badge', text: t('settings.liveBadge') })),
        h('span', { class: 'cap' }, h('span', { class: 'grow', text: nm }), active ? icon('check', 14) : null)
      ));
    }
    card.appendChild(liveGrid);
    const curFps = w.fps === 60 ? 60 : 30;
    card.appendChild(selectRow(t('settings.wpFps'), t('settings.wpFpsDesc'), curFps, [
      { value: 30, label: t('settings.wpFpsValue', { n: 30 }) },
      { value: 60, label: t('settings.wpFpsValue', { n: 60 }) }
    ], (v) => sv('startPage.wallpaper.fps', Number(v) === 60 ? 60 : 30)));
    card.appendChild(rangeRow(t('settings.wpDim'), t('settings.wpDimDesc'), typeof w.dim === 'number' ? w.dim : 0.42, 0.1, 0.9, 0.02, (v) => sv('startPage.wallpaper.dim', v), (v) => `${Math.round(Number(v) * 100)}%`));
    const fx = sp.effects || {};
    card.appendChild(toggleRow(t('settings.fxGlow'), t('settings.fxGlowDesc'), !!fx.glow, (v) => sv('startPage.effects.glow', !!v)));
    card.appendChild(toggleRow(t('settings.fxParticles'), t('settings.fxParticlesDesc'), !!fx.particles, (v) => sv('startPage.effects.particles', !!v)));
    return card;
  }
  async function importWallpaper() {
    const r = await call('media.import', { kind: 'wallpapers' });
    if (!r || !r.ok) { errToast(r); return; }
    if (r.canceled) return;
    const imported = r.imported || [];
    const skipped = r.skipped || [];
    if (imported.length) {
      toast(t('settings.wpImported', { n: imported.length }));
      await sv('startPage.wallpaper.type', 'custom');
      await sv('startPage.wallpaper.value', imported[imported.length - 1].file);
    } else if (skipped.length) toast(t('settings.wpImportNone'), 'error');
    await refreshState();
  }
  // ── Live wallpaper previews (settings gallery) ────────────────
  function stopLivePreviews() {
    if (S.liveObs) { try { S.liveObs.disconnect(); } catch (_) {} S.liveObs = null; }
    for (const it of S.livePreviews) { try { it.pl.stop(); } catch (_) {} }
    S.livePreviews = [];
  }
  function startLivePreviews() {
    stopLivePreviews();
    if (!S.body || !window.PGLiveWall) return;
    const cvs = Array.from(S.body.querySelectorAll('canvas.wp-live-cv'));
    if (!cvs.length) return;
    for (const cv of cvs) {
      const scene = cv.getAttribute('data-live-scene');
      S.livePreviews.push({ el: cv, pl: window.PGLiveWall.player(cv, scene, { fps: 30 }) });
    }
    const inView = new Set();
    const sync = () => {
      for (const it of S.livePreviews) {
        const on = inView.has(it.el) && !document.hidden;
        if (on) { if (!it.pl.running) { it.pl.resize(); it.pl.start(); } } else it.pl.stop();
      }
    };
    S.liveSync = sync;
    if ('IntersectionObserver' in window) {
      S.liveObs = new IntersectionObserver((entries) => {
        for (const e of entries) { if (e.isIntersecting) inView.add(e.target); else inView.delete(e.target); }
        sync();
      }, { rootMargin: '80px' });
      for (const it of S.livePreviews) S.liveObs.observe(it.el);
    } else { for (const it of S.livePreviews) inView.add(it.el); sync(); }
  }

  function secAppearance() {
    const st = S.state; const s = cur(); const th = s.theme || {};
    const out = [];
    // Presets + preview
    const c1 = PU.card({ title: t('settings.presets'), icon: 'palette', desc: t('settings.presetsDesc') });
    c1.appendChild(themePreview());
    const grid = h('div', { class: 'preset-grid' });
    for (const p of PRESETS) {
      grid.appendChild(h('button', { class: `preset${presetMatches(p) ? ' active' : ''}`, type: 'button', onClick: async () => { await applyPreset(p); requestRender(false); } },
        h('div', { class: 'bars' },
          h('span', { style: { background: p.colors.bg } }), h('span', { style: { background: p.colors.surface } }), h('span', { style: { background: p.colors.surface2 } }),
          h('span', { style: { background: p.colors.accent } }), h('span', { style: { background: p.colors.accent2 } })
        ),
        h('div', { class: 'nm', text: t(`settings.preset.${p.id}`) })
      ));
    }
    c1.appendChild(grid);
    c1.appendChild(selectRow(t('settings.mode'), t('settings.modeDesc'), th.mode || 'dark', [
      { value: 'dark', label: t('settings.modeDark') }, { value: 'light', label: t('settings.modeLight') }
    ], (v) => sv('theme.mode', v)));
    out.push(c1);
    out.push(themeLibraryCard());

    // Accent + colors
    const c2 = PU.card({ title: t('settings.accent'), icon: 'sparkles', desc: t('settings.accentDesc') });
    const sw = h('div', { class: 'swatches', style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } });
    for (const a of ACCENTS) {
      const active = String(th.accent || '').toLowerCase() === a.c;
      sw.appendChild(h('button', {
        type: 'button', class: `swatch${active ? ' active' : ''}`, title: t(`settings.accentColor.${a.id}`), 'aria-label': t(`settings.accentColor.${a.id}`),
        style: { width: '32px', height: '32px', borderRadius: '10px', border: active ? '2px solid var(--text)' : '2px solid transparent', background: `linear-gradient(135deg, ${a.c}, ${a.c2})`, cursor: 'pointer', boxShadow: active ? `0 0 14px ${a.c}` : 'none' },
        onClick: async () => { await sv('theme.accent', a.c); await sv('theme.accent2', a.c2); await sv('theme.glow', a.c); requestRender(false); }
      }));
    }
    c2.appendChild(sw);
    c2.appendChild(colorRow(t('settings.accent'), t('settings.accentDesc'), th.accent, (v) => sv('theme.accent', v)));
    c2.appendChild(colorRow(t('settings.accent2'), t('settings.accent2Desc'), th.accent2, (v) => sv('theme.accent2', v)));
    c2.appendChild(colorRow(t('settings.glowColor'), t('settings.glowColorDesc'), th.glow, (v) => sv('theme.glow', v)));
    c2.appendChild(colorRow(t('settings.colorBg'), t('settings.colorBgDesc'), th.bg, (v) => sv('theme.bg', v)));
    c2.appendChild(colorRow(t('settings.colorSurface'), t('settings.colorSurfaceDesc'), th.surface, (v) => sv('theme.surface', v)));
    c2.appendChild(colorRow(t('settings.colorSurface2'), t('settings.colorSurface2Desc'), th.surface2, (v) => sv('theme.surface2', v)));
    c2.appendChild(colorRow(t('settings.colorText'), t('settings.colorTextDesc'), th.text, (v) => sv('theme.text', v)));
    c2.appendChild(colorRow(t('settings.colorMuted'), t('settings.colorMutedDesc'), th.muted, (v) => sv('theme.muted', v)));
    out.push(c2);

    // Window chrome
    const c3 = PU.card({ title: t('settings.chrome'), icon: 'layout', desc: t('settings.chromeDesc') });
    c3.appendChild(rangeRow(t('settings.radius'), t('settings.radiusDesc'), Number(th.radius) || 10, 0, 24, 1, (v) => sv('theme.radius', v), (v) => `${Math.round(v)} px`));
    c3.appendChild(rangeRow(t('settings.glowStrength'), t('settings.glowStrengthDesc'), typeof th.glowStrength === 'number' ? th.glowStrength : 0.55, 0, 1, 0.05, (v) => sv('theme.glowStrength', v), (v) => `${Math.round(Number(v) * 100)}%`));
    c3.appendChild(rangeRow(t('settings.opacity'), t('settings.opacityDesc'), typeof th.opacity === 'number' ? th.opacity : 0.94, 0.6, 1, 0.02, (v) => sv('theme.opacity', v), (v) => `${Math.round(Number(v) * 100)}%`));
    c3.appendChild(toggleRow(t('settings.blur'), t('settings.blurDesc'), th.blur !== false, (v) => sv('theme.blur', !!v)));
    c3.appendChild(selectRow(t('settings.animations'), t('settings.animationsDesc'), th.animations || 'full', [
      { value: 'full', label: t('settings.animFull') }, { value: 'reduced', label: t('settings.animReduced') }, { value: 'off', label: t('settings.animOff') }
    ], (v) => sv('theme.animations', v)));
    c3.appendChild(selectRow(t('settings.tabStyle'), t('settings.tabStyleDesc'), th.tabStyle || 'rounded', [
      { value: 'rounded', label: t('settings.tabRounded') }, { value: 'square', label: t('settings.tabSquare') }, { value: 'pill', label: t('settings.tabPill') }
    ], (v) => sv('theme.tabStyle', v)));
    c3.appendChild(selectRow(t('settings.density'), t('settings.densityDesc'), th.density || 'comfortable', [
      { value: 'comfortable', label: t('settings.densityComfortable') }, { value: 'compact', label: t('settings.densityCompact') }
    ], (v) => sv('theme.density', v)));
    c3.appendChild(rangeRow(t('settings.uiScale'), t('settings.uiScaleDesc'), Number(th.uiScale) || 1, 0.85, 1.3, 0.05, (v) => sv('theme.uiScale', v), (v) => `${Math.round(Number(v) * 100)}%`));
    out.push(c3);

    out.push(wallpaperCard(st, s));
    out.push(cursorCard(st, s));
    return out;
  }

  // ── Layout ────────────────────────────────────────────────────
  async function saveSidebarSites(list) {
    const ok = await sv('layout.sidebar.sites', list);
    if (ok) requestRender(false);
  }
  async function addSidebarSite() {
    const sites = ((cur().layout || {}).sidebar || {}).sites || [];
    if (sites.length >= 30) { toast(t('sidebar.limit'), 'error'); return; }
    const res = await promptForm({
      title: t('sidebar.addTitle'), submitLabel: t('sidebar.add'),
      fields: [
        { name: 'url', label: t('sidebar.urlLabel'), placeholder: 'https://example.com/' },
        { name: 'title', label: t('newtab.tileTitle'), placeholder: t('newtab.tileTitlePlaceholder'), maxLength: 40 }
      ]
    });
    if (!res) return;
    const url = normUrl(res.url);
    if (!url) { toast(t('sidebar.invalidUrl'), 'error'); return; }
    let title = String(res.title || '').trim().slice(0, 40);
    if (!title) { try { title = new URL(url).hostname.replace(/^www\./, ''); } catch (_) { title = url; } }
    await saveSidebarSites([...sites, { id: PG.uid('site'), title, url, icon: '' }]);
  }
  async function editSidebarSite(idx) {
    const sites = (((cur().layout || {}).sidebar || {}).sites || []).slice();
    const site = sites[idx]; if (!site) return;
    const res = await promptForm({
      title: t('settings.sidebarEdit'), submitLabel: t('newtab.tileSave'),
      fields: [
        { name: 'url', label: t('sidebar.urlLabel'), value: site.url, placeholder: 'https://example.com/' },
        { name: 'title', label: t('newtab.tileTitle'), value: site.title, maxLength: 40 }
      ]
    });
    if (!res) return;
    const url = normUrl(res.url);
    if (!url) { toast(t('sidebar.invalidUrl'), 'error'); return; }
    site.url = url; site.title = String(res.title || '').trim().slice(0, 40) || site.title;
    await saveSidebarSites(sites);
  }
  // ── Toolbar editor ────────────────────────────────────────────
  // Full WYSIWYG customization of the top toolbar: drag & drop between the two zones, resize (slider or corner grip),
  // hide/show buttons, global size and reset. Stored through toolbar.layout so the main process sanitizes every change.
  function tbLayout() { return TM.normalize(cur().layout || {}); }
  function tbName(id) { return t(TM.keyFor(id)); }
  function tbSelect(id) { S.tbSel = S.tbSel === id ? '' : id; requestRender(true); }
  async function tbSave(patch) {
    const r = await call('toolbar.layout', patch || {});
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return null; }
    const lay = r.layout;
    mut('layout.toolbarLeft', lay.left); mut('layout.toolbarItems', lay.right);
    mut('layout.toolbarSizes', lay.sizes); mut('layout.toolbarSize', lay.size);
    mut('layout.toolbarLayoutVersion', lay.version || TM.LAYOUT_VERSION);
    return lay;
  }
  async function tbHide(id) {
    const lay = tbLayout();
    if (S.tbSel === id) S.tbSel = '';
    await tbSave({ left: lay.left.filter((x) => x !== id), right: lay.right.filter((x) => x !== id) });
    requestRender(true);
  }
  async function tbAdd(id) {
    const lay = tbLayout();
    if (!TM.isHidden(lay, id)) return;
    const left = lay.left.slice(), right = lay.right.slice();
    if (TM.zoneOf(id) === 'left') left.push(id); else right.push(id);
    S.tbSel = id;
    await tbSave({ left, right });
    requestRender(true);
  }
  async function tbReset() {
    S.tbSel = '';
    const lay = await tbSave({ reset: true });
    if (lay) toast(t('settings.tbxResetToast'), 'ok');
    requestRender(true);
  }
  // ── New tab rail editor ────────────────────────────────────────
  // Sidebar buttons are edited directly on the new tab page; this card exposes the global size, hidden buttons and reset.
  function ntLayout() { return NM.normalize(cur().layout || {}); }
  function ntName(id) { return t(NM.keyFor(id)); }
  async function ntSave(patch) {
    const r = await call('newtab.layout', patch || {});
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return null; }
    const lay = r.layout;
    mut('layout.newtabMain', lay.main); mut('layout.newtabFoot', lay.foot);
    mut('layout.newtabSizes', lay.sizes); mut('layout.newtabSize', lay.size);
    mut('layout.newtabLayoutVersion', lay.version || NM.LAYOUT_VERSION);
    return lay;
  }
  function tbxButton(lay, id) {
    const size = TM.sizeOf(lay, id);
    const name = tbName(id);
    const sel = S.tbSel === id;
    const props = {
      class: `tbxi${sel ? ' sel' : ''}${id === 'perf' ? ' perf' : ''}`, 'data-tbx-id': id, draggable: 'true',
      role: 'button', tabindex: '0', title: t('settings.tbxItemTitle', { name }), 'aria-label': name, 'aria-pressed': sel ? 'true' : 'false'
    };
    const kids = [];
    if (id === 'perf') {
      const f = size / 32;
      const pid = ((S.state && S.state.perf) || {}).activeProfile || 'normal';
      props.style = { height: `${Math.round(26 * f)}px`, fontSize: `${(11.5 * f).toFixed(1)}px`, padding: `0 ${Math.round(10 * f)}px`, borderRadius: `${Math.round(13 * f)}px` };
      kids.push(h('span', { class: 'tbxi-ic', html: PG.icon('cpu', Math.round(14 * f)) }), h('span', { class: 'tbxi-txt', text: t(`perf.${pid}`) }));
    } else {
      props.style = { width: `${size}px`, height: `${size}px`, borderRadius: `${Math.round(size * 0.31)}px` };
      kids.push(h('span', { class: 'tbxi-ic', html: PG.icon(TM.ICON[id] || 'circle', 16) }));
    }
    kids.push(h('span', { class: 'tbxi-x', 'data-tbx': 'hide', title: t('settings.tbxHide'), 'aria-hidden': 'true', html: PG.icon('x', 9) }));
    kids.push(h('span', { class: 'tbxi-grip', 'data-tbx': 'resize', title: t('settings.tbxResizeHint'), draggable: 'false' }));
    return h('div', props, ...kids);
  }
  function tbxZone(lay, zone) {
    const ids = zone === 'left' ? lay.left : lay.right;
    const box = h('div', { class: 'tbx-zone', 'data-tbx-zone': zone });
    for (const id of ids) box.appendChild(tbxButton(lay, id));
    if (!ids.length) box.appendChild(h('span', { class: 'tbx-empty', text: t('settings.tbxZoneEmpty') }));
    return box;
  }
  function tbxInspector(lay) {
    const box = h('div', { class: 'tbx-inspector' });
    const id = S.tbSel;
    if (!id || TM.isHidden(lay, id)) {
      box.appendChild(h('div', { class: 'note', text: t('settings.tbxSelect') }));
      return box;
    }
    const size = TM.sizeOf(lay, id);
    const custom = lay.sizes[id] !== undefined;
    const label = h('span', { class: 'mono', text: `${size} px` });
    const slider = h('input', { type: 'range', min: TM.MIN_SIZE, max: TM.MAX_SIZE, step: 1, value: size, 'aria-label': t('settings.tbxSize') });
    slider.addEventListener('input', () => { label.textContent = `${slider.value} px`; });
    slider.addEventListener('change', async () => {
      const v = TM.clampSize(Number(slider.value));
      const sizes = Object.assign({}, tbLayout().sizes);
      if (v === lay.size) delete sizes[id]; else sizes[id] = v;
      await tbSave({ sizes });
      requestRender(true);
    });
    box.appendChild(h('div', { class: 'tbx-insp-head' },
      h('span', { class: 'tbxi-mini', html: PG.icon(TM.ICON[id] || 'circle', 14) }),
      h('span', { class: 'tbx-insp-name', text: t('settings.tbxSelected', { name: tbName(id), n: size }) }),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn sm', type: 'button', title: t('settings.tbxResetSize'), disabled: !custom, onClick: async () => {
        const sizes = Object.assign({}, tbLayout().sizes); delete sizes[id];
        await tbSave({ sizes }); requestRender(true);
      } }, icon('restore', 13), h('span', { text: t('settings.tbxResetSize') })),
      h('button', { class: 'btn sm danger', type: 'button', title: t('settings.tbxHide'), onClick: () => tbHide(id) }, icon('x', 13), h('span', { text: t('settings.tbxHide') }))
    ));
    box.appendChild(h('div', { class: 'setting' },
      h('div', { class: 'meta' }, h('div', { class: 'name', text: t('settings.tbxSize') }), h('div', { class: 'sub', text: t('settings.tbxSizeDesc') })),
      h('div', { class: 'ctrl' }, h('div', { class: 'row' }, slider, label))
    ));
    return box;
  }
  function buildToolbarEditor() {
    const lay = tbLayout();
    if (S.tbSel && TM.isHidden(lay, S.tbSel)) S.tbSel = '';
    if (S.tbDrag && TM.isHidden(lay, S.tbDrag)) S.tbDrag = null;
    const box = h('div', { class: 'tbx-wrap' });
    const prev = h('div', { class: 'tbx', role: 'group', 'aria-label': t('settings.tbxPreviewAria') });
    const left = tbxZone(lay, 'left');
    const right = tbxZone(lay, 'right');
    const omni = h('div', { class: 'tbx-omni' }, h('span', { class: 'tbx-omni-ic', html: PG.icon('globe', 13) }), h('span', { text: t('settings.tbxOmni') }));
    prev.appendChild(left); prev.appendChild(omni); prev.appendChild(right);
    box.appendChild(prev);

    // Drop position for drag & drop: zone by cursor relative to the omnibox, index by button midpoints.
    const dropTarget = (e) => {
      const dragId = S.tbDrag; if (!dragId) return null;
      const item = e.target.closest ? e.target.closest('[data-tbx-id]') : null;
      let zone = '';
      if (item && prev.contains(item)) { const id = item.getAttribute('data-tbx-id'); zone = lay.left.includes(id) ? 'left' : (lay.right.includes(id) ? 'right' : ''); }
      if (!zone) {
        const r = omni.getBoundingClientRect();
        zone = (e.clientX < r.left + r.width / 2) ? 'left' : 'right';
      }
      const container = zone === 'left' ? left : right;
      const list = Array.from(container.querySelectorAll('[data-tbx-id]')).filter((el) => el.getAttribute('data-tbx-id') !== dragId);
      let index = list.length; let beforeEl = null;
      for (let i = 0; i < list.length; i++) {
        const r = list[i].getBoundingClientRect();
        if (e.clientX < r.left + r.width / 2) { index = i; beforeEl = list[i]; break; }
      }
      return { zone, index, beforeEl, list };
    };
    const clearMarks = () => prev.querySelectorAll('.drop-before,.drop-after,.tbx-dragging').forEach((x) => x.classList.remove('drop-before', 'drop-after', 'tbx-dragging'));
    prev.addEventListener('dragstart', (e) => {
      const item = e.target.closest ? e.target.closest('[data-tbx-id]') : null;
      if (!item || (e.target.closest && e.target.closest('.tbxi-grip'))) { e.preventDefault(); return; }
      S.tbDrag = item.getAttribute('data-tbx-id');
      try { e.dataTransfer.setData('text/plain', S.tbDrag); e.dataTransfer.effectAllowed = 'move'; } catch (_) {}
      item.classList.add('tbx-dragging');
    });
    prev.addEventListener('dragover', (e) => {
      if (!S.tbDrag) return;
      const tgt = dropTarget(e); if (!tgt) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      const markEl = tgt.beforeEl || tgt.list[tgt.list.length - 1] || null;
      prev.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
      if (markEl) markEl.classList.add(tgt.beforeEl ? 'drop-before' : 'drop-after');
    });
    prev.addEventListener('drop', async (e) => {
      if (!S.tbDrag) return;
      e.preventDefault();
      const dragId = S.tbDrag; const tgt = dropTarget(e);
      S.tbDrag = null; clearMarks();
      if (!tgt) { requestRender(true); return; }
      const curl = tbLayout();
      const l = curl.left.filter((x) => x !== dragId), r = curl.right.filter((x) => x !== dragId);
      (tgt.zone === 'left' ? l : r).splice(Math.max(0, Math.min((tgt.zone === 'left' ? l : r).length, tgt.index)), 0, dragId);
      S.tbSel = dragId;
      await tbSave({ left: l, right: r });
      requestRender(true);
    });
    prev.addEventListener('dragend', () => { if (S.tbDrag) { S.tbDrag = null; clearMarks(); requestRender(true); } });
    prev.addEventListener('click', (e) => {
      const item = e.target.closest ? e.target.closest('[data-tbx-id]') : null; if (!item) return;
      const id = item.getAttribute('data-tbx-id');
      if (e.target.closest('[data-tbx="hide"]')) { tbHide(id); return; }
      if (e.target.closest('[data-tbx="resize"]')) return;
      tbSelect(id);
    });
    prev.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const item = e.target.closest ? e.target.closest('[data-tbx-id]') : null; if (!item) return;
      e.preventDefault(); tbSelect(item.getAttribute('data-tbx-id'));
    });
    // Corner grip: drag horizontally/vertically to resize the button in place (live preview), save on release.
    prev.addEventListener('mousedown', (e) => {
      const grip = e.target.closest ? e.target.closest('[data-tbx="resize"]') : null; if (!grip) return;
      const item = grip.closest('[data-tbx-id]'); if (!item) return;
      e.preventDefault(); e.stopPropagation();
      const id = item.getAttribute('data-tbx-id');
      const startX = e.clientX, startY = e.clientY, startSize = TM.sizeOf(tbLayout(), id);
      let curSize = startSize, moved = false;
      const icEl = item.querySelector('.tbxi-ic');
      const txtEl = item.querySelector('.tbxi-txt');
      const paint = () => {
        if (id === 'perf') {
          const f = curSize / 32;
          item.style.height = `${Math.round(26 * f)}px`; item.style.fontSize = `${(11.5 * f).toFixed(1)}px`;
          item.style.padding = `0 ${Math.round(10 * f)}px`; item.style.borderRadius = `${Math.round(13 * f)}px`;
          if (txtEl) txtEl.style.fontSize = `${(11.5 * f).toFixed(1)}px`;
        } else {
          item.style.width = `${curSize}px`; item.style.height = `${curSize}px`; item.style.borderRadius = `${Math.round(curSize * 0.31)}px`;
        }
      };
      const move = (ev) => {
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        const next = TM.clampSize(startSize + (Math.abs(dx) >= Math.abs(dy) ? dx : dy));
        if (next !== curSize) { curSize = next; moved = true; paint(); }
      };
      const up = async () => {
        window.removeEventListener('mousemove', move, true);
        window.removeEventListener('mouseup', up, true);
        if (!moved) { tbSelect(id); return; }
        if (curSize === startSize) { requestRender(true); return; }
        const lay2 = tbLayout(); const sizes = Object.assign({}, lay2.sizes);
        if (curSize === lay2.size) delete sizes[id]; else sizes[id] = curSize;
        S.tbSel = id;
        await tbSave({ sizes });
        requestRender(true);
      };
      window.addEventListener('mousemove', move, true);
      window.addEventListener('mouseup', up, true);
    });

    box.appendChild(tbxInspector(lay));
    return { box, prev };
  }

  function secLayout() {
    const s = cur(); const lay = s.layout || {}; const sb = lay.sidebar || {};
    const out = [];
    const c1 = PU.card({ title: t('settings.tabsLayout'), icon: 'layout', desc: t('settings.tabsLayoutDesc') });
    c1.appendChild(selectRow(t('settings.tabPosition'), t('settings.tabPositionDesc'), lay.tabPosition || 'top', [
      { value: 'top', label: t('settings.tabPosTop') }, { value: 'left', label: t('settings.tabPosLeft') }
    ], (v) => sv('layout.tabPosition', v)));
    c1.appendChild(rangeRow(t('settings.verticalTabsWidth'), t('settings.verticalTabsWidthDesc'), Number(lay.verticalTabsWidth) || 240, 180, 420, 4, (v) => sv('layout.verticalTabsWidth', v), (v) => `${Math.round(v)} px`));
    c1.appendChild(toggleRow(t('settings.bookmarksBar'), t('settings.bookmarksBarDesc'), lay.bookmarksBar !== false, (v) => sv('layout.bookmarksBar', !!v)));
    c1.appendChild(toggleRow(t('settings.musicBar'), t('settings.musicBarDesc'), lay.musicBar !== false, (v) => sv('layout.musicBar', !!v)));
    c1.appendChild(toggleRow(t('settings.autoGroup'), t('settings.autoGroupDesc'), !!lay.autoGroupBySite, async (v) => { await sv('layout.autoGroupBySite', !!v); }));
    out.push(c1);

    const c2 = PU.card({ title: t('settings.sidebar'), icon: 'sidebar', desc: t('settings.sidebarDesc') });
    c2.appendChild(toggleRow(t('settings.sidebarVisible'), t('settings.sidebarVisibleDesc'), sb.visible !== false, (v) => sv('layout.sidebar.visible', !!v)));
    c2.appendChild(rangeRow(t('settings.sidebarWidth'), t('settings.sidebarWidthDesc'), Number(sb.width) || 216, 150, 420, 6, (v) => sv('layout.sidebar.width', v), (v) => `${Math.round(v)} px`));
    c2.appendChild(h('div', { class: 'hk-group-title', text: t('settings.sidebarSites') }));
    const sites = sb.sites || [];
    const list = h('div', { class: 'pill-list' });
    if (!sites.length) list.appendChild(h('div', { class: 'note', text: t('sidebar.empty') }));
    sites.forEach((site, idx) => {
      list.appendChild(h('div', { class: 'pill-row' },
        icon('globe', 14),
        h('span', { class: 'grow', text: `${site.title || site.url}` }),
        h('span', { class: 'note', text: site.url }),
        ibtn('edit', t('settings.sidebarEdit'), '', () => editSidebarSite(idx)),
        ibtn('trash', t('sidebar.remove'), 'danger', async () => { const arr = sites.slice(); arr.splice(idx, 1); await saveSidebarSites(arr); })
      ));
    });
    c2.appendChild(list);
    c2.appendChild(h('div', { class: 'mt8' }, btn(t('sidebar.add'), 'sm', addSidebarSite, 'plus')));
    out.push(c2);

    const c3 = PU.card({ title: t('settings.toolbar'), icon: 'menu', desc: t('settings.toolbarDesc') });
    const tlay = tbLayout();
    c3.appendChild(rangeRow(t('settings.tbxAllSize'), t('settings.tbxAllSizeDesc'), tlay.size, TM.MIN_SIZE, TM.MAX_SIZE, 1, async (v) => {
      await tbSave({ size: TM.clampSize(v) });
      requestRender(true);
    }, (v) => `${Math.round(v)} px`));
    c3.appendChild(buildToolbarEditor().box);
    const hidden = TM.ALL.filter((id) => TM.isHidden(tlay, id));
    c3.appendChild(h('div', { class: 'hk-group-title', text: t('settings.tbxHidden') }));
    if (hidden.length) {
      const hb = h('div', { class: 'chip-list tbx-hidden' });
      for (const id of hidden) {
        hb.appendChild(h('button', { class: 'btn sm tbx-add', type: 'button', 'data-add-id': id, title: t('toolbar.add'), onClick: () => tbAdd(id) }, icon('plus', 13), h('span', { text: tbName(id) })));
      }
      c3.appendChild(hb);
    } else {
      c3.appendChild(h('div', { class: 'note', text: t('settings.tbxNoneHidden') }));
    }
    c3.appendChild(h('div', { class: 'note mt8', text: t('settings.toolbarHint') }));
    c3.appendChild(h('div', { class: 'setting-actions tbx-actions' },
      btn(t('settings.tbxReset'), 'sm', async () => { await tbReset(); }, 'restore'),
      btn(t('settings.tbxEditOnBar'), 'sm', async () => {
        const r = await call('toolbar.edit', {});
        if (!r || !r.ok) toast((r && r.error) || t('toast.actionFailed'), 'error'); else toast(t('settings.tbxEditOnBarToast'), 'ok');
      }, 'layout', t('settings.tbxEditOnBarTitle'))
    ));
    out.push(c3);

    const c4 = PU.card({ title: t('settings.newtabRail'), icon: 'grid', desc: t('settings.newtabRailDesc') });
    const nlay = ntLayout();
    c4.appendChild(rangeRow(t('settings.newtabRailSize'), t('settings.newtabRailSizeDesc'), nlay.size, NM.MIN_SIZE, NM.MAX_SIZE, 1, async (v) => {
      await ntSave({ size: NM.clampSize(v) });
      requestRender(true);
    }, (v) => `${Math.round(v)} px`));
    c4.appendChild(h('div', { class: 'hk-group-title', text: t('settings.newtabRailHidden') }));
    const nhidden = NM.ALL.filter((id) => NM.isHidden(nlay, id));
    if (nhidden.length) {
      const nb = h('div', { class: 'chip-list nt-hidden-list' });
      for (const id of nhidden) {
        nb.appendChild(h('button', { class: 'btn sm', type: 'button', 'data-ntadd-id': id, title: t('newtab.editAdd'), onClick: async () => {
          const l = ntLayout(); const main = l.main.slice(), foot = l.foot.slice();
          if (NM.zoneOf(id) === 'foot') foot.push(id); else main.push(id);
          const lay = await ntSave({ main, foot });
          if (lay) requestRender(true);
        } }, icon('plus', 13), h('span', { text: ntName(id) })));
      }
      c4.appendChild(nb);
    } else c4.appendChild(h('div', { class: 'note', text: t('settings.newtabRailNoneHidden') }));
    c4.appendChild(h('div', { class: 'setting-actions nt-rail-actions' },
      btn(t('settings.newtabRailReset'), 'sm', async () => {
        const lay = await ntSave({ reset: true });
        if (lay) toast(t('settings.newtabRailResetToast'), 'ok');
        requestRender(true);
      }, 'restore'),
      btn(t('settings.newtabRailEdit'), 'sm', async () => {
        const r = await call('open', { url: 'pelix://newtab/?edit=1' });
        if (!r || !r.ok) toast((r && r.error) || t('toast.actionFailed'), 'error');
      }, 'layout', t('settings.newtabRailEditTitle'))
    ));
    out.push(c4);
    return out;
  }

  // ── Start page & search ───────────────────────────────────────
  let cityResults = null; let cityBusy = false; let cityQuery = '';
  function secStart() {
    const st = S.state; const s = cur(); const sp = s.startPage || {}; const search = s.search || {};
    const out = [];
    const c1 = PU.card({ title: t('settings.search'), icon: 'search', desc: t('settings.searchDesc') });
    const engines = st.engines || [];
    c1.appendChild(selectRow(t('settings.searchEngine'), t('settings.searchEngineDesc'), search.engine || 'google', engines.map((e) => ({ value: e.id, label: e.name })), (v) => sv('search.engine', v)));
    c1.appendChild(inputRow(t('settings.customName'), t('settings.customNameDesc'), search.customName || '', t('settings.customNamePlaceholder'), async (v) => { await sv('search.customName', String(v || '').trim().slice(0, 40)); }, { live: true }));
    c1.appendChild(inputRow(t('settings.customUrl'), t('settings.customUrlDesc'), search.customUrl || '', 'https://example.com/search?q=%s', async (v, input) => {
      const val = String(v || '').trim();
      if (val && (!/^https:\/\//i.test(val) || !val.includes('%s'))) { toast(t('settings.customUrlInvalid'), 'error'); input.value = search.customUrl || ''; return; }
      await sv('search.customUrl', val);
    }, { mono: true }));
    out.push(c1);

    const c2 = PU.card({ title: t('settings.startBlocks'), icon: 'grid', desc: t('settings.startBlocksDesc') });
    c2.appendChild(toggleRow(t('settings.showClock'), t('settings.showClockDesc'), sp.showClock !== false, (v) => sv('startPage.showClock', !!v)));
    c2.appendChild(toggleRow(t('settings.showDate'), t('settings.showDateDesc'), sp.showDate !== false, (v) => sv('startPage.showDate', !!v)));
    c2.appendChild(toggleRow(t('settings.showWorkspaces'), t('settings.showWorkspacesDesc'), sp.showWorkspaces !== false, (v) => sv('startPage.showWorkspaces', !!v)));
    c2.appendChild(toggleRow(t('settings.showWidgets'), t('settings.showWidgetsDesc'), sp.showWidgets !== false, (v) => sv('startPage.showWidgets', !!v)));
    c2.appendChild(rangeRow(t('settings.columns'), t('settings.columnsDesc'), Number(sp.columns) || 6, 3, 8, 1, (v) => sv('startPage.columns', v), (v) => t('settings.columnsValue', { n: Math.round(v) })));
    c2.appendChild(h('div', { class: 'note', text: t('settings.tilesHint') }));
    if (sp.tiles && sp.tiles.length) c2.appendChild(h('div', { class: 'row mt8' }, btn(t('settings.resetTiles'), 'sm', async () => {
      const ok = await PG.confirmDialog({ title: t('settings.resetTiles'), message: t('settings.resetTilesConfirm'), confirmLabel: t('settings.resetTiles'), danger: true });
      if (ok) { await sv('startPage.tiles', DEFAULT_TILES.slice()); requestRender(false); }
    }, 'restore')));
    out.push(c2);

    // Weather
    const c3 = PU.card({ title: t('settings.weather'), icon: 'cloudSun', desc: t('settings.weatherDesc') });
    c3.appendChild(toggleRow(t('settings.showWeather'), t('settings.showWeatherDesc'), sp.showWeather !== false, (v) => sv('startPage.showWeather', !!v)));
    c3.appendChild(selectRow(t('settings.weatherUnit'), t('settings.weatherUnitDesc'), sp.weatherUnit || 'celsius', [
      { value: 'celsius', label: t('settings.unitCelsius') }, { value: 'fahrenheit', label: t('settings.unitFahrenheit') }
    ], (v) => sv('startPage.weatherUnit', v)));
    c3.appendChild(h('div', { class: 'setting' },
      h('div', { class: 'meta' }, h('div', { class: 'name', text: t('settings.weatherCity') }), h('div', { class: 'sub', text: t('settings.weatherCityDesc', { city: sp.weatherCity || '—' }) })),
      h('div', { class: 'ctrl' }, h('span', { class: 'badge accent', text: sp.weatherCity || '—' }))
    ));
    const cityInput = h('input', { class: 'input', id: 'setCityInput', type: 'text', placeholder: t('settings.weatherCityPlaceholder'), spellcheck: 'false', value: cityQuery });
    cityInput.addEventListener('input', () => { cityQuery = cityInput.value; });
    const searchBtn = btn(t('settings.weatherSearch'), 'sm', async () => {
      const q = String(cityInput.value || '').trim();
      if (q.length < 2) { toast(t('settings.weatherCityTooShort'), 'error'); return; }
      cityQuery = q; cityBusy = true; render();
      const r = await call('weather.search', { query: q });
      cityBusy = false;
      if (!r || !r.ok) { cityResults = null; toast((r && r.error) || t('toast.actionFailed'), 'error'); render(); return; }
      cityResults = { query: q, items: r.items || [] };
      render();
      const again = $('setCityInput'); if (again) again.focus();
    }, 'search');
    cityInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); searchBtn.click(); } });
    c3.appendChild(PU.setting(t('settings.weatherCitySearch'), t('settings.weatherCitySearchDesc'), h('div', { class: 'row' }, cityInput, searchBtn)));
    if (cityBusy) c3.appendChild(h('div', { class: 'note', html: `<span class="spinner"></span> ${esc(t('settings.weatherSearching'))}` }));
    if (cityResults) {
      const resList = h('div', { class: 'pill-list mt8' });
      if (!cityResults.items.length) resList.appendChild(h('div', { class: 'note', text: t('settings.weatherNoResults', { query: cityResults.query }) }));
      cityResults.items.forEach((c) => {
        const label = [c.name, c.admin1, c.country].filter(Boolean).join(', ');
        resList.appendChild(h('div', { class: 'pill-row' }, icon('pin', 14), h('span', { class: 'grow', text: label }),
          btn(t('settings.weatherPick'), 'sm', async () => {
            await sv('startPage.weatherCity', c.name);
            await sv('startPage.weatherLat', c.latitude);
            await sv('startPage.weatherLon', c.longitude);
            cityResults = null;
            toast(t('settings.weatherPicked', { city: c.name }));
            requestRender(false);
          }, 'check')));
      });
      c3.appendChild(resList);
    }
    c3.appendChild(h('div', { class: 'note mt8', text: t('settings.weatherPrivacy') }));
    out.push(c3);
    return out;
  }

  // ── Modules ───────────────────────────────────────────────────
  function secModules() {
    const s = cur(); const mods = s.modules || {}; const st = S.state || {};
    const out = [];
    const card = PU.card({ title: t('settings.modules'), icon: 'grid', desc: t('settings.modulesDesc') });
    for (const id of MODULES) card.appendChild(toggleRow(t(`settings.mod.${id}`), t(`settings.mod.${id}.desc`), mods[id] !== false, (v) => sv(`modules.${id}`, !!v)));
    out.push(card);
    // Interface sounds: module gate (above) + master switch, volume, groups, per-event previews.
    const fx = PU.card({ title: t('sounds.title'), icon: 'volume', desc: t('sounds.desc') });
    const snd = (s.sounds && typeof s.sounds === 'object') ? s.sounds : {};
    const sndOn = snd.enabled !== false;
    const sndGrp = (snd.groups && typeof snd.groups === 'object') ? snd.groups : {};
    const modOn = mods.sounds !== false;
    const subH = (text) => h('div', { class: 'snd-sub', style: { margin: '16px 0 4px', fontSize: '10.5px', fontWeight: '700', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--muted)' }, text });
    if (!modOn) fx.appendChild(h('div', { class: 'banner warn', html: `${PG.icon('info', 16)}<span class="grow">${esc(t('sounds.offNote'))}</span>` }));
    else if (!sndOn) fx.appendChild(h('div', { class: 'banner warn', html: `${PG.icon('info', 16)}<span class="grow">${esc(t('sounds.offNote'))}</span>` }));
    if (st.game && st.game.active) fx.appendChild(h('div', { class: 'banner warn', html: `${PG.icon('game', 16)}<span class="grow">${esc(t('sounds.gameNote'))}</span>` }));
    fx.appendChild(toggleRow(t('sounds.title'), t('sounds.desc'), sndOn, (v) => sv('sounds.enabled', !!v), !modOn));
    fx.appendChild(rangeRow(t('settings.soundVolume'), t('settings.soundVolumeDesc'), typeof snd.volume === 'number' ? snd.volume : 0.6, 0, 1, 0.05, (v) => sv('sounds.volume', v), (v) => `${Math.round(Number(v) * 100)}%`));
    subH(t('settings.soundEvents'));
    fx.appendChild(toggleRow(t('sounds.groups.interface'), '', sndGrp.interface !== false, (v) => sv('sounds.groups.interface', !!v), !modOn || !sndOn));
    fx.appendChild(toggleRow(t('sounds.groups.tabs'), '', sndGrp.tabs !== false, (v) => sv('sounds.groups.tabs', !!v), !modOn || !sndOn));
    fx.appendChild(toggleRow(t('sounds.groups.notifications'), t('settings.notificationSoundDesc'), sndGrp.notifications !== false, (v) => sv('sounds.groups.notifications', !!v), !modOn || !sndOn));
    fx.appendChild(toggleRow(t('settings.notificationSound'), '', (s.privacy && s.privacy.notificationSound) !== false, (v) => sv('privacy.notificationSound', !!v), !modOn || !sndOn));
    fx.appendChild(toggleRow(t('sounds.groups.downloads'), '', sndGrp.downloads !== false, (v) => sv('sounds.groups.downloads', !!v), !modOn || !sndOn));
    fx.appendChild(toggleRow(t('sounds.groups.errors'), '', sndGrp.errors !== false, (v) => sv('sounds.groups.errors', !!v), !modOn || !sndOn));
    fx.appendChild(toggleRow(t('sounds.groups.game'), '', sndGrp.game !== false, (v) => sv('sounds.groups.game', !!v), !modOn || !sndOn));
    subH(t('sounds.preview'));
    const evGrid = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '8px', marginTop: '6px' } });
    for (const ev of SOUND_EVENTS) {
      const nm = t(`sounds.events.${ev}`);
      evGrid.appendChild(h('button', {
        class: 'btn snd-prev', type: 'button', title: t('sounds.previewEvent', { name: nm }), disabled: !modOn,
        onClick: () => { if (window.PGSounds) window.PGSounds.preview(ev); }
      },
        h('span', { class: 'ic', html: PG.icon('play', 13) }),
        h('span', { class: 'grow', style: { textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, text: nm }),
        h('span', { style: { fontSize: '10px', opacity: '.58', textTransform: 'uppercase', letterSpacing: '.06em' }, text: t('sounds.preview') })
      ));
    }
    fx.appendChild(evGrid);
    out.push(fx);
    return out;
  }

  // ── Privacy ───────────────────────────────────────────────────
  function hostFromInput(raw) {
    let s = String(raw || '').trim().toLowerCase();
    if (!s) return '';
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0];
    try { s = new URL(`http://${s}`).hostname; } catch (_) { return ''; }
    return /^[a-z0-9.-]+$/.test(s) && s.includes('.') ? s.replace(/^www\./, '') : '';
  }
  async function filtersUpdate(kind) {
    if (S.busy.filters) return;
    S.busy.filters = kind; render();
    try {
      const r = kind === 'blocklist' ? await call('filters.updateBlocklist', {}) : await call('filters.update', {});
      if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
      const res = r.result || {};
      if (res.ok) toast(kind === 'blocklist' ? t('settings.filtersUpdatedBlocklist', { n: r.domains || 0 }) : t('settings.filtersUpdated'), res.partial || (res.errors && res.errors.length) ? 'error' : 'ok');
      else toast(`${t('settings.filtersUpdateFailed')}${res.errors && res.errors.length ? `: ${res.errors.join('; ')}` : ''}`, 'error');
      await refreshState();
    } finally { S.busy.filters = ''; requestRender(true); }
  }
  async function clearData(kind, titleKey, messageKey) {
    const ok = await PG.confirmDialog({ title: t(titleKey), message: t(messageKey), confirmLabel: t('settings.dataClearBtn'), danger: true });
    if (!ok) return;
    const payload = kind === 'cache' ? { cache: true } : kind === 'cookies' ? { cookies: true } : kind === 'storage' ? { storage: true } : kind === 'history' ? { history: true } : kind === 'downloads' ? { downloadsList: true } : {};
    const r = await call('data.clear', payload);
    if (!r || !r.ok) { errToast(r); return; }
    toast(t('settings.dataCleared'), 'ok');
    await refreshState();
  }
  function secPrivacy() {
    const st = S.state; const s = cur(); const p = s.privacy || {};
    const out = [];
    const stats = st.filters || {};
    const c1 = PU.card({ title: t('settings.filters'), icon: 'shield', desc: t('settings.filtersDesc') });
    if (S.busy.filters) c1.appendChild(h('div', { class: 'banner info', html: `<span class="spinner"></span><span class="grow">${esc(t('settings.filtersUpdating'))}</span>` }));
    c1.appendChild(toggleRow(t('settings.adblock'), t('settings.adblockDesc'), p.adblockEnabled !== false, (v) => sv('privacy.adblockEnabled', !!v)));
    c1.appendChild(toggleRow(t('settings.cosmetic'), t('settings.cosmeticDesc'), p.cosmetic !== false, (v) => sv('privacy.cosmetic', !!v)));
    c1.appendChild(toggleRow(t('settings.autoUpdateLists'), t('settings.autoUpdateListsDesc'), p.autoUpdateLists !== false, (v) => sv('privacy.autoUpdateLists', !!v)));
    c1.appendChild(toggleRow(t('settings.blocklist'), t('settings.blocklistDesc'), p.blocklistEnabled !== false, (v) => sv('privacy.blocklistEnabled', !!v)));
    c1.appendChild(h('div', { class: 'kv-inline mt8' },
      h('span', null, h('b', { text: t('settings.filterNetworkRules') }), String(stats.networkRules || 0)),
      h('span', null, h('b', { text: t('settings.filterExceptions') }), String(stats.exceptions || 0)),
      h('span', null, h('b', { text: t('settings.filterCosmetic') }), String(stats.genericCosmetic || 0)),
      h('span', null, h('b', { text: t('settings.filterDomainCosmetic') }), String(stats.domainCosmeticRules || 0)),
      h('span', null, h('b', { text: t('settings.blocklistDomains') }), String(st.blocklistCount || 0))
    ));
    c1.appendChild(h('div', { class: 'setting-actions mt8' },
      btn(t('settings.filtersUpdate'), 'sm', () => filtersUpdate('filters'), 'refresh'),
      btn(t('settings.filtersUpdateBlocklist'), 'sm', () => filtersUpdate('blocklist'), 'refresh')
    ));
    c1.appendChild(h('div', { class: 'mon-status' },
      h('span', null, `${t('settings.filtersUpdatedAt')}: `, h('b', { text: p.lastFilterUpdate ? PG.formatDate(p.lastFilterUpdate) : t('settings.never') })),
      h('span', null, `${t('settings.blocklistUpdatedAt')}: `, h('b', { text: p.lastBlocklistUpdate ? PG.formatDate(p.lastBlocklistUpdate) : t('settings.never') }))
    ));
    c1.appendChild(h('div', { class: 'note mt8', text: t('settings.filtersSources') }));
    out.push(c1);

    // Whitelist
    const c2 = PU.card({ title: t('settings.whitelist'), icon: 'check', desc: t('settings.whitelistDesc') });
    const wl = Array.isArray(p.whitelist) ? p.whitelist : [];
    const chips = h('div', { class: 'chip-list' });
    if (!wl.length) chips.appendChild(h('span', { class: 'note', text: t('settings.whitelistEmpty') }));
    wl.forEach((host) => chips.appendChild(h('span', { class: 'chip inline' }, icon('globe', 13), h('span', { text: host }),
      h('button', { class: 'rm', type: 'button', title: t('settings.remove'), 'aria-label': t('settings.remove'), html: PG.icon('x', 12), onClick: async () => { await sv('privacy.whitelist', wl.filter((x) => x !== host)); requestRender(false); } })
    )));
    c2.appendChild(chips);
    const wlInput = h('input', { class: 'input', type: 'text', placeholder: 'example.com', spellcheck: 'false', value: S.wlInput || '' });
    wlInput.addEventListener('input', () => { S.wlInput = wlInput.value; });
    const addWl = async () => {
      const host = hostFromInput(wlInput.value);
      if (!host) { toast(t('settings.whitelistInvalid'), 'error'); return; }
      if (wl.includes(host)) { toast(t('settings.whitelistExists')); return; }
      S.wlInput = '';
      await sv('privacy.whitelist', [...wl, host]);
      requestRender(true);
    };
    wlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addWl(); } });
    c2.appendChild(PU.setting(t('settings.whitelistAdd'), t('settings.whitelistAddDesc'), h('div', { class: 'row' }, wlInput, btn(t('settings.add'), '', addWl, 'plus'))));
    out.push(c2);

    // Cookies & notifications
    const c3 = PU.card({ title: t('settings.cookies'), icon: 'database', desc: t('settings.cookiesDesc') });
    c3.appendChild(selectRow(t('settings.cookiesPolicy'), t('settings.cookiesPolicyDesc'), p.cookiesPolicy || 'allow', [
      { value: 'allow', label: t('settings.cookiesAllow') }, { value: 'third', label: t('settings.cookiesThird') }, { value: 'all', label: t('settings.cookiesNone') }
    ], (v) => sv('privacy.cookiesPolicy', v)));
    c3.appendChild(toggleRow(t('settings.pageNotifications'), t('settings.pageNotificationsDesc'), p.notificationsEnabled !== false, (v) => sv('privacy.notificationsEnabled', !!v)));
    c3.appendChild(toggleRow(t('settings.notificationSound'), t('settings.notificationSoundDesc'), p.notificationSound !== false, (v) => sv('privacy.notificationSound', !!v)));
    c3.appendChild(h('div', { class: 'note mt8', text: t('settings.perSiteNote') }));
    out.push(c3);

    // Clear data
    const c4 = PU.card({ title: t('settings.data'), icon: 'trash', desc: t('settings.dataDesc'), cls: 'danger-zone' });
    const rows = [
      ['cache', 'settings.dataCache', 'settings.dataCacheDesc'],
      ['cookies', 'settings.dataCookies', 'settings.dataCookiesDesc'],
      ['storage', 'settings.dataStorage', 'settings.dataStorageDesc'],
      ['history', 'settings.dataHistory', 'settings.dataHistoryDesc'],
      ['downloads', 'settings.dataDownloads', 'settings.dataDownloadsDesc']
    ];
    for (const [kind, nameKey, descKey] of rows) {
      c4.appendChild(h('div', { class: 'setting' },
        h('div', { class: 'meta' }, h('div', { class: 'name', text: t(nameKey) }), h('div', { class: 'sub', text: t(descKey) })),
        h('div', { class: 'ctrl' }, btn(t('settings.dataClearBtn'), 'danger sm', () => clearData(kind, `settings.dataConfirm.${kind}.title`, `settings.dataConfirm.${kind}.msg`), 'trash'))
      ));
    }
    out.push(c4);
    return out;
  }

  // ── Downloads ─────────────────────────────────────────────────
  function secDownloads() {
    const s = cur(); const d = s.downloads || {}; const st = S.state;
    const out = [];
    const c1 = PU.card({ title: t('settings.downloadsFolder'), icon: 'download', desc: t('settings.downloadsFolderDesc') });
    c1.appendChild(inputRow(t('settings.downloadsDirectory'), t('settings.downloadsDirectoryDesc', { path: (st.paths && st.paths.downloads) || '' }), d.directory || '', t('settings.downloadsDirectoryPlaceholder'), async (v, input) => {
      const val = String(v || '').trim();
      if (val && !/^[a-zA-Z]:[\\/]/.test(val) && !/^\\\\/.test(val)) { toast(t('settings.downloadsDirInvalid'), 'error'); input.value = d.directory || ''; return; }
      await sv('downloads.directory', val);
    }, { mono: true }));
    c1.appendChild(h('div', { class: 'setting-actions' }, btn(t('downloads.openFolder'), 'sm', async () => { const r = await call('downloads.cmd', { action: 'openDir' }); if (r && r.ok && r.result && r.result.ok === false) errToast(r.result); }, 'folder')));
    c1.appendChild(toggleRow(t('settings.downloadsAsk'), t('settings.downloadsAskDesc'), !!d.askWhereToSave, (v) => sv('downloads.askWhereToSave', !!v)));
    c1.appendChild(selectRow(t('settings.downloadsConcurrent'), t('settings.downloadsConcurrentDesc'), Number(d.maxConcurrent) || 3, [1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: String(n) })), (v) => sv('downloads.maxConcurrent', Number(v) || 3)));
    c1.appendChild(toggleRow(t('settings.downloadsScan'), t('settings.downloadsScanDesc'), d.autoScan !== false, (v) => sv('downloads.autoScan', !!v)));
    c1.appendChild(h('div', { class: 'note mt8', text: t('settings.downloadsScanNote') }));
    out.push(c1);
    return out;
  }

  // ── Startup ───────────────────────────────────────────────────
  function secStartup() {
    const s = cur(); const su = s.startup || {};
    const out = [];
    const c1 = PU.card({ title: t('settings.startup'), icon: 'power', desc: t('settings.startupDesc') });
    c1.appendChild(inputRow(t('settings.homepage'), t('settings.homepageDesc'), su.homepage || 'pelix://newtab', 'pelix://newtab', async (v, input) => {
      const val = String(v || '').trim();
      const ok = val === 'pelix://newtab' || /^https?:\/\/[^\s]+$/i.test(val);
      if (!ok) { toast(t('settings.homepageInvalid'), 'error'); input.value = su.homepage || 'pelix://newtab'; return; }
      await sv('startup.homepage', val);
    }, { mono: true }));
    c1.appendChild(h('div', { class: 'setting-actions' }, btn(t('settings.homepageReset'), 'sm', async () => { await sv('startup.homepage', 'pelix://newtab'); requestRender(true); }, 'restore')));
    c1.appendChild(toggleRow(t('settings.restoreSession'), t('settings.restoreSessionDesc'), su.restoreSession !== false, (v) => sv('startup.restoreSession', !!v)));
    c1.appendChild(toggleRow(t('settings.restoreOnCrash'), t('settings.restoreOnCrashDesc'), su.restoreOnCrash !== false, (v) => sv('startup.restoreOnCrash', !!v)));
    c1.appendChild(h('div', { class: 'note mt8', text: t('settings.noAutostart') }));
    out.push(c1);
    return out;
  }

  // ── Performance ───────────────────────────────────────────────
  async function setProfile(id) {
    const r = await call('perf.setProfile', { id });
    if (!r || !r.ok) { errToast(r); return; }
    toast(t('monitor.profileSet', { name: t(`perf.${id}`) }), 'ok');
    await refreshState();
  }
  async function updateCustom(patch) {
    const r = await call('perf.updateCustom', patch);
    if (!r || !r.ok) { errToast(r); return; }
    await refreshState();
  }
  function profileSummary(p) {
    const parts = [];
    parts.push(p.sleepAfterMinutes > 0 ? t('monitor.profSleep', { n: p.sleepAfterMinutes }) : t('monitor.profNoSleep'));
    parts.push(p.backgroundThrottling ? t('monitor.profThrottleOn') : t('monitor.profThrottleOff'));
    if (p.sleepOnMemoryPercent > 0) parts.push(t('monitor.profMem', { n: p.sleepOnMemoryPercent }));
    if (p.maxBackgroundTabs > 0) parts.push(t('monitor.profBgTabs', { n: p.maxBackgroundTabs }));
    if (p.gameExtraSleep) parts.push(t('monitor.profGameSleep'));
    return parts.join(' · ');
  }
  function bindingEditor(bindings) {
    const list = h('div', { class: 'pill-list' });
    if (!bindings.length) list.appendChild(h('div', { class: 'note', text: t('monitor.gameBindingsEmpty') }));
    bindings.forEach((b, idx) => {
      list.appendChild(h('div', { class: 'pill-row' }, icon('game', 14), h('span', { class: 'grow mono', text: b.process }), h('span', { class: 'badge accent', text: t(`perf.${b.profile}`) }),
        ibtn('trash', t('monitor.gameBindingRemove'), 'danger', async () => { const arr = bindings.slice(); arr.splice(idx, 1); await sv('performance.gameBindings', arr); requestRender(false); })
      ));
    });
    const proc = h('input', { class: 'input', type: 'text', placeholder: t('monitor.gameProcessPlaceholder'), spellcheck: 'false', style: { width: '180px' } });
    const psel = h('select', { class: 'input' }, ...PROFILES.map((id) => h('option', { value: id, text: t(`perf.${id}`) })));
    const add = btn(t('monitor.gameBindingAdd'), 'sm', async () => {
      const name = String(proc.value || '').trim().replace(/\.exe$/i, '').toLowerCase();
      if (!name || !/^[a-z0-9 _.-]{1,80}$/.test(name)) { proc.focus(); return; }
      let arr = bindings.filter((b) => b.process !== name);
      arr.push({ process: name, profile: psel.value });
      if (arr.length > 60) arr = arr.slice(-60);
      await sv('performance.gameBindings', arr);
      proc.value = '';
      requestRender(false);
    }, 'plus');
    return h('div', null, list, h('div', { class: 'row mt8' }, proc, psel, add), h('div', { class: 'note mt8', text: t('monitor.gameBindingsHint') }));
  }
  function secPerformance() {
    const st = S.state; const s = cur(); const perf = st.perf || {}; const profiles = perf.profiles || {}; const c = profiles.custom || {};
    const out = [];
    const c1 = PU.card({ title: t('monitor.profilesTitle'), icon: 'activity', desc: t('monitor.profilesDesc') });
    const grid = h('div', { class: 'prof-cards' });
    for (const id of PROFILES) {
      const p = profiles[id] || {}; const active = perf.activeProfile === id;
      grid.appendChild(h('div', { class: `prof-card${active ? ' active' : ''}` },
        h('div', { class: 'prof-title' }, icon(id === 'max' ? 'activity' : id === 'balanced' ? 'sparkles' : id === 'custom' ? 'settings' : 'shield', 15), h('span', { text: t(`perf.${id}`) })),
        h('div', { class: 'prof-alt', text: t(`perf.${id}.desc`) }),
        h('div', { class: 'note', text: profileSummary(p) }),
        active ? h('span', { class: 'badge accent', text: t('monitor.profileActive') }) : btn(t('monitor.profileUse'), 'sm', () => setProfile(id), 'check')
      ));
    }
    c1.appendChild(grid);
    c1.appendChild(toggleRow(t('monitor.memoryGuard'), t('monitor.memoryGuardDesc'), perf.memoryGuard !== false, (v) => sv('performance.memoryGuard', !!v)));
    out.push(c1);

    const c2 = PU.card({ title: t('monitor.customTitle'), icon: 'settings', desc: t('monitor.customDesc') });
    const num = (nameKey, descKey, value, min, max, key) => {
      const input = h('input', { class: 'input', type: 'number', min: String(min), max: String(max), step: '1', value: String(Number(value) || 0), style: { width: '110px' } });
      input.addEventListener('change', () => { const n = Math.max(min, Math.min(max, Math.round(Number(input.value) || 0))); input.value = String(n); updateCustom({ [key]: n }); });
      return setting(t(nameKey), t(descKey), input);
    };
    c2.appendChild(num('monitor.customSleepAfter', 'monitor.customSleepAfterDesc', c.sleepAfterMinutes || 0, 0, 1440, 'sleepAfterMinutes'));
    c2.appendChild(num('monitor.customSleepMem', 'monitor.customSleepMemDesc', c.sleepOnMemoryPercent || 0, 0, 99, 'sleepOnMemoryPercent'));
    c2.appendChild(num('monitor.customMaxBgTabs', 'monitor.customMaxBgTabsDesc', c.maxBackgroundTabs || 0, 0, 100, 'maxBackgroundTabs'));
    c2.appendChild(toggleRow(t('monitor.customThrottle'), t('monitor.customThrottleDesc'), c.backgroundThrottling !== false, (v) => updateCustom({ backgroundThrottling: !!v })));
    c2.appendChild(toggleRow(t('monitor.customGameSleep'), t('monitor.customGameSleepDesc'), !!c.gameExtraSleep, (v) => updateCustom({ gameExtraSleep: !!v })));
    c2.appendChild(h('div', { class: 'note mt8', text: t('monitor.customNote') }));
    out.push(c2);
    return out;
  }

  // ── Game mode ─────────────────────────────────────────────────
  async function gameCmd(method, payload, okKey) {
    const r = await call(method, payload);
    if (!r || !r.ok) { errToast(r); return; }
    if (okKey) toast(t(okKey), 'ok');
    await refreshState();
  }
  function secGame() {
    const st = S.state; const s = cur(); const g = st.game || {}; const gm = s.gameMode || {};
    const out = [];
    const c1 = PU.card({ title: t('game.title'), icon: 'game', desc: t('game.desc') });
    if (!(s.modules && s.modules.gameMode !== false)) {
      c1.appendChild(h('div', { class: 'banner warn', html: `${PG.icon('info', 16)}<span class="grow">${esc(t('game.disabled'))}</span>` }));
      out.push(c1);
      return out;
    }
    const bits = [];
    bits.push(g.active ? t('monitor.gameActive') : t('monitor.gameInactive'));
    if (g.manual) bits.push(t('monitor.gameManualOn'));
    if (g.detected) bits.push(t('monitor.gameDetected', { name: g.detected.name || t('monitor.gameUnknown') }));
    c1.appendChild(h('div', { class: 'kv-inline' }, ...bits.map((b) => h('span', { class: 'badge accent', text: b }))));
    c1.appendChild(h('div', { class: 'setting-actions mt8' },
      btn(g.manual ? t('game.turnOff') : t('game.turnOn'), g.manual ? 'danger' : 'primary', () => gameCmd('game.setManual', { active: !g.manual }), 'game'),
      btn(t('monitor.gameHud'), '', async () => { await PG.action('gameHud'); }, 'activity')
    ));
    const target = g.manualProfile || g.defaultProfile || 'max';
    const sel = h('select', { class: 'input' }, ...PROFILES.map((id) => h('option', { value: id, selected: id === target, text: t(`perf.${id}`) })));
    sel.addEventListener('change', () => gameCmd('game.setManualProfile', { profileId: sel.value }));
    c1.appendChild(setting(t('game.profileLabel'), t('monitor.gameProfileDesc'), sel));
    c1.appendChild(selectRow(t('game.defaultProfile'), t('game.defaultProfileDesc'), gm.defaultProfile || 'max', PROFILES.map((id) => ({ value: id, label: t(`perf.${id}`) })), (v) => sv('gameMode.defaultProfile', v)));
    c1.appendChild(toggleRow(t('monitor.gameAutoDetect'), t('monitor.gameAutoDetectDesc'), gm.autoDetect !== false, (v) => sv('gameMode.autoDetect', !!v)));
    c1.appendChild(toggleRow(t('game.useBinding'), t('game.useBindingDesc'), gm.useProfileFromBinding !== false, (v) => sv('gameMode.useProfileFromBinding', !!v)));
    c1.appendChild(toggleRow(t('monitor.gameExtraSleep'), t('monitor.gameExtraSleepDesc'), gm.extraSleep !== false, (v) => sv('gameMode.extraSleep', !!v)));
    c1.appendChild(toggleRow(t('monitor.gamePauseWallpaper'), t('monitor.gamePauseWallpaperDesc'), gm.pauseWallpaper !== false, (v) => sv('gameMode.pauseWallpaper', !!v)));
    c1.appendChild(toggleRow(t('monitor.gameSuspendNotif'), t('monitor.gameSuspendNotifDesc'), gm.suspendNotifications !== false, (v) => sv('gameMode.suspendNotifications', !!v)));
    c1.appendChild(selectRow(t('monitor.gameBehavior'), t('monitor.gameBehaviorDesc'), gm.behavior || 'minimize', [
      { value: 'minimize', label: t('monitor.gameBehaviorMinimize') }, { value: 'background', label: t('monitor.gameBehaviorBackground') }, { value: 'none', label: t('monitor.gameBehaviorNone') }
    ], (v) => sv('gameMode.behavior', v)));
    if (g.watcherError) c1.appendChild(h('div', { class: 'banner warn mt8', html: `${PG.icon('alert', 16)}<span class="grow">${esc(t('monitor.gameWatcherError', { error: g.watcherError }))}</span>` }));
    else c1.appendChild(h('div', { class: 'note mt8', text: g.watcherRunning ? t('game.watcherRunning') : t('game.watcherIdle') }));
    out.push(c1);

    const c2 = PU.card({ title: t('monitor.gameBindings'), icon: 'layers', desc: t('monitor.gameBindingsHint') });
    c2.appendChild(bindingEditor(Array.isArray(g.bindings) ? g.bindings : []));
    out.push(c2);
    return out;
  }

  // ── Hotkeys ───────────────────────────────────────────────────
  function evToAccel(e) {
    const k0 = e.key;
    if (['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(k0)) return '';
    let k;
    if (k0 === ' ') k = 'Space';
    else if (k0 === 'Escape') k = 'Escape';
    else if (k0 === 'Enter') k = 'Enter';
    else if (k0 === 'Tab') k = 'Tab';
    else if (k0 === 'Backspace') k = 'Backspace';
    else if (k0 === 'Delete') k = 'Delete';
    else if (k0 === 'Insert') k = 'Insert';
    else if (k0 === 'Home') k = 'Home';
    else if (k0 === 'End') k = 'End';
    else if (k0 === 'PageUp') k = 'PageUp';
    else if (k0 === 'PageDown') k = 'PageDown';
    else if (/^Arrow/.test(k0)) k = k0.slice(5);
    else if (/^F([1-9]|1[0-2])$/.test(k0)) k = k0.toUpperCase();
    else if (k0 === '+') k = '=';
    else if (k0.length === 1) k = k0.toUpperCase();
    else return '';
    const mods = [];
    if (e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Super');
    return [...mods, k].join('+');
  }
  function stopCapture(rerender) {
    const had = !!S.capture;
    S.capture = null;
    call('hotkeys.capture', { active: false }).catch(() => {});
    if (rerender && had) scheduleRender();
  }
  async function startCapture(actionId) {
    if (S.captureBusy) return;
    if (S.capture === actionId) { stopCapture(true); return; }
    S.capture = actionId;
    await call('hotkeys.capture', { active: true });
    render();
  }
  async function finishCapture(accel) {
    if (!S.capture || S.captureBusy) return;
    const id = S.capture;
    S.captureBusy = true;
    stopCapture(false);
    try {
      let r = await call('hotkeys.set', { id, accelerator: accel });
      if (r && r.conflict) {
        const otherId = r.conflict;
        const ok = await PG.confirmDialog({
          title: t('hotkeys.conflictTitle'),
          message: t('hotkeys.conflictBody', { key: r.accelerator || accel, action: t(`hotkeys.action.${id}`), other: t(`hotkeys.action.${otherId}`) }),
          confirmLabel: t('hotkeys.reassign')
        });
        if (ok) r = await call('hotkeys.set', { id, accelerator: accel, force: true });
        else r = null;
      }
      if (r && r.ok) toast(t('hotkeys.savedToast', { key: r.accelerator || accel }));
      else if (r) errToast(r);
      await refreshState();
    } finally { S.captureBusy = false; scheduleRender(); }
  }
  document.addEventListener('keydown', (e) => {
    if (!S.capture) return;
    e.preventDefault(); e.stopPropagation();
    if (e.repeat) return;
    if (e.key === 'Escape') { stopCapture(true); return; }
    if (['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(e.key)) return;
    const accel = evToAccel(e);
    if (!accel) return;
    finishCapture(accel);
  }, true);
  window.addEventListener('blur', () => { if (S.capture) stopCapture(false); });
  async function hotkeyCmd(method, payload, okKey) {
    const r = await call(method, payload);
    if (!r || !r.ok) errToast(r);
    else if (okKey) toast(t(okKey), 'ok');
    await refreshState();
  }
  function secHotkeys() {
    const st = S.state; const hk = st.hotkeys || { actions: [], conflicts: [] };
    const out = [];
    const c1 = PU.card({ title: t('hotkeys.title'), icon: 'keyboard', desc: t('hotkeys.desc') });
    if (S.capture) c1.appendChild(h('div', { class: 'banner info', html: `${PG.icon('keyboard', 16)}<span class="grow">${esc(t('hotkeys.captureHint', { action: t(`hotkeys.action.${S.capture}`) }))}</span>` }));
    const conflicts = hk.conflicts || [];
    if (conflicts.length) {
      c1.appendChild(h('div', { class: 'banner err hk-conflict-banner', html: `${PG.icon('alert', 16)}<span class="grow">${esc(t('hotkeys.conflictsBanner', { n: conflicts.length }))}</span>` }));
    }
    c1.appendChild(h('div', { class: 'setting-actions' }, btn(t('hotkeys.resetAll'), '', () => hotkeyCmd('hotkeys.resetAll', {}, 'hotkeys.resetAllDone'), 'restore')));
    const actions = hk.actions || [];
    for (const group of HOTKEY_GROUPS) {
      const list = actions.filter((a) => a.group === group);
      if (!list.length) continue;
      const box = h('div', { class: 'card', style: { marginTop: '12px', background: 'color-mix(in srgb, var(--surface2) 40%, transparent)' } });
      box.appendChild(h('div', { class: 'hk-group-title', style: { marginTop: '0' }, text: t(`hotkeys.group.${group}`) }));
      for (const a of list) {
        const capturing = S.capture === a.id;
        const keyLabel = a.accelerator ? a.accelerator : t('hotkeys.unbound');
        box.appendChild(h('div', { class: 'hk-row' },
          h('div', { class: 'nm' }, h('span', { text: t(`hotkeys.action.${a.id}`) }), a.default && a.isCustom ? h('small', { text: t('hotkeys.defaultIs', { key: a.default }) }) : null),
          h('button', {
            class: `hk-key${a.accelerator ? '' : ' empty'}${capturing ? ' capturing' : ''}${a.conflict ? ' conflict' : ''}`, type: 'button',
            title: capturing ? t('hotkeys.captureHintShort') : t('hotkeys.captureTitle'),
            text: capturing ? t('hotkeys.pressKeys') : keyLabel,
            onClick: () => startCapture(a.id)
          }),
          ibtn('restore', t('hotkeys.resetOne'), '', () => hotkeyCmd('hotkeys.resetOne', { id: a.id })),
          ibtn('x', t('hotkeys.clear'), 'danger', () => hotkeyCmd('hotkeys.set', { id: a.id, accelerator: '' }, 'hotkeys.clearedToast'))
        ));
      }
      c1.appendChild(box);
    }
    c1.appendChild(h('div', { class: 'note mt12', text: t('hotkeys.note') }));
    out.push(c1);
    return out;
  }

  // ── Passwords ─────────────────────────────────────────────────
  function secPasswords() {
    const s = cur(); const pw = s.passwords || {};
    const out = [];
    const c1 = PU.card({ title: t('settings.passwords'), icon: 'key', desc: t('settings.passwordsDesc') });
    c1.appendChild(selectRow(t('settings.pwAutoLock'), t('settings.pwAutoLockDesc'), Number(pw.autoLockMinutes) === 0 ? 0 : (Number(pw.autoLockMinutes) || 10), [
      { value: 0, label: t('settings.pwLockNever') }, { value: 1, label: t('settings.pwLockMinutes', { n: 1 }) }, { value: 5, label: t('settings.pwLockMinutes', { n: 5 }) },
      { value: 10, label: t('settings.pwLockMinutes', { n: 10 }) }, { value: 15, label: t('settings.pwLockMinutes', { n: 15 }) }, { value: 30, label: t('settings.pwLockMinutes', { n: 30 }) }, { value: 60, label: t('settings.pwLockMinutes', { n: 60 }) }
    ], (v) => sv('passwords.autoLockMinutes', Number(v) || 0)));
    c1.appendChild(h('div', { class: 'setting-actions' }, btn(t('settings.pwManage'), '', async () => { await PG.go('pelix://passwords/'); }, 'key')));
    c1.appendChild(h('div', { class: 'note mt8', text: t('settings.pwNote') }));
    out.push(c1);
    return out;
  }

  // ── Backups ───────────────────────────────────────────────────
  async function loadBackups() {
    const r = await call('backups.list');
    if (r && r.ok) { S.backups = { backups: r.backups || [], settings: r.settings || {} }; scheduleRender(); }
  }
  async function backupCreate() {
    const r = await call('backups.create', {});
    if (!r || !r.ok) { errToast(r); return; }
    if (S.backups) S.backups.backups = r.backups || [];
    toast(t('settings.backupCreated'), 'ok');
    scheduleRender();
  }
  async function backupRestore(file, savedAt) {
    const ok = await PG.confirmDialog({ title: t('settings.backupRestore'), message: t('settings.backupRestoreConfirm', { date: savedAt ? PG.formatDate(savedAt) : file }), confirmLabel: t('settings.backupRestoreBtn') });
    if (!ok) return;
    const r = await call('backups.restore', { file });
    if (!r || !r.ok) { errToast(r); return; }
    toast(t('settings.backupRestored'), 'ok');
    await refreshState();
  }
  function secBackups() {
    const b = S.backups; const out = [];
    if (!b) { out.push(h('div', { class: 'note', html: `<span class="spinner"></span> ${esc(t('settings.loading'))}` })); return out; }
    const bs = b.settings || {};
    const c1 = PU.card({ title: t('settings.backups'), icon: 'database', desc: t('settings.backupsDesc') });
    c1.appendChild(toggleRow(t('settings.backupAuto'), t('settings.backupAutoDesc'), bs.auto !== false, (v) => sv('backups.auto', !!v)));
    c1.appendChild(selectRow(t('settings.backupInterval'), t('settings.backupIntervalDesc'), Number(bs.intervalMinutes) || 5, [1, 3, 5, 10, 15, 30, 60].map((n) => ({ value: n, label: t('settings.minutesN', { n }) })), (v) => sv('backups.intervalMinutes', Number(v) || 5)));
    c1.appendChild(selectRow(t('settings.backupKeep'), t('settings.backupKeepDesc'), Number(bs.keep) || 12, [3, 6, 12, 24, 50].map((n) => ({ value: n, label: t('settings.backupCountN', { n }) })), (v) => sv('backups.keep', Number(v) || 12)));
    c1.appendChild(h('div', { class: 'setting-actions mt8' },
      btn(t('settings.backupCreate'), 'primary', backupCreate, 'plus'),
      btn(t('settings.backupOpenFolder'), '', async () => { const r = await call('backups.openFolder', {}); if (r && !r.ok) errToast(r); }, 'folder')
    ));
    out.push(c1);
    const c2 = PU.card({ title: t('settings.backupList'), icon: 'restore', desc: t('settings.backupListDesc') });
    const list = b.backups || [];
    if (!list.length) c2.appendChild(h('div', { class: 'note', text: t('settings.backupEmpty') }));
    else {
      for (const item of list) {
        let reasonKey = `settings.backupReason.${item.reason}`;
        let reasonLabel = t(reasonKey);
        if (reasonLabel === reasonKey) reasonLabel = item.reason || '';
        c2.appendChild(h('div', { class: 'list-item' },
          h('div', { class: 'ic-box', html: PG.icon('database', 16) }),
          h('div', { class: 'title-wrap', style: { flex: '1 1 auto', minWidth: 0 } },
            h('div', { class: 't', text: PG.formatDate(item.savedAt) }),
            h('div', { class: 's', text: `${reasonLabel} · ${t('settings.backupTabs', { n: item.tabs || 0 })} · ${t('settings.backupWindows', { n: item.windows || 0 })}` })
          ),
          btn(t('settings.backupRestore'), 'sm', () => backupRestore(item.file, item.savedAt), 'restore')
        ));
      }
    }
    out.push(c2);
    return out;
  }

  // ── Profiles ──────────────────────────────────────────────────
  async function profileCreate() {
    const res = await promptForm({ title: t('settings.profileCreate'), submitLabel: t('settings.profileCreateBtn'), fields: [{ name: 'name', label: t('settings.profileName'), placeholder: t('settings.profileNamePlaceholder'), maxLength: 40 }] });
    if (!res) return;
    const name = String(res.name || '').trim();
    if (!name) return;
    const color = PROFILE_COLORS[Math.floor(Math.random() * PROFILE_COLORS.length)];
    const r = await call('profiles.create', { name, color });
    if (!r || !r.ok) { errToast(r); return; }
    S.profiles = { profiles: r.profiles || [], activeId: r.activeId || '' };
    toast(t('settings.profileCreated', { name: r.profile ? r.profile.name : name }), 'ok');
    requestRender(true);
  }
  async function profileRename(p) {
    const res = await promptForm({ title: t('settings.profileRename'), submitLabel: t('dialog.ok'), fields: [{ name: 'name', label: t('settings.profileName'), value: p.name, maxLength: 40 }] });
    if (!res) return;
    const name = String(res.name || '').trim();
    if (!name) return;
    const r = await call('profiles.rename', { id: p.id, name });
    if (!r || !r.ok) { errToast(r); return; }
    if (S.profiles) { S.profiles.profiles = r.profiles || S.profiles.profiles; }
    await refreshState();
  }
  async function profileRemove(p) {
    const ok = await PG.confirmDialog({ title: t('settings.profileRemove'), message: t('settings.profileRemoveConfirm', { name: p.name }), confirmLabel: t('settings.profileRemoveBtn'), danger: true });
    if (!ok) return;
    const r = await call('profiles.remove', { id: p.id });
    if (!r || !r.ok) { errToast(r); return; }
    S.profiles = { profiles: r.profiles || [], activeId: r.activeId || '' };
    toast(t('settings.profileRemoved', { name: p.name }), 'ok');
    requestRender(true);
  }
  async function profileActivate(p) {
    const ok = await PG.confirmDialog({ title: t('settings.profileActivate'), message: t('settings.profileActivateConfirm', { name: p.name }), confirmLabel: t('settings.profileActivateBtn') });
    if (!ok) return;
    const r = await call('profiles.activate', { id: p.id });
    if (!r || !r.ok) { errToast(r); return; }
    toast(t('settings.profileRelaunching'));
  }
  function secProfiles() {
    const st = S.state; const pf = S.profiles; const out = [];
    if (!pf) { out.push(h('div', { class: 'note', html: `<span class="spinner"></span> ${esc(t('settings.loading'))}` })); return out; }
    const c1 = PU.card({ title: t('settings.profiles'), icon: 'users', desc: t('settings.profilesDesc') });
    if (st.app && st.app.isPrivate) c1.appendChild(h('div', { class: 'banner warn', html: `${PG.icon('incognito', 16)}<span class="grow">${esc(t('profile.noPrivate'))}</span>` }));
    for (const p of pf.profiles) {
      const active = p.id === pf.activeId;
      const letter = String(p.name || '?').trim().charAt(0).toUpperCase() || '?';
      c1.appendChild(h('div', { class: `profile-item${active ? ' active' : ''}`, style: { marginBottom: '8px' } },
        h('div', { class: 'profile-dot', style: { background: p.color || 'var(--accent)' }, text: letter }),
        h('div', { style: { flex: '1 1 auto', minWidth: '0' } },
          h('div', { style: { fontWeight: '600' }, text: p.name }),
          h('div', { class: 'note', text: active ? t('settings.profileActiveNote') : t('settings.profileIdleNote') })
        ),
        active ? h('span', { class: 'badge accent', text: t('settings.profileActive') }) : btn(t('settings.profileActivate'), 'sm', () => profileActivate(p), 'restore'),
        ibtn('edit', t('settings.profileRename'), '', () => profileRename(p)),
        active ? null : ibtn('trash', t('settings.profileRemove'), 'danger', () => profileRemove(p))
      ));
    }
    c1.appendChild(h('div', { class: 'setting-actions mt8' }, btn(t('settings.profileCreate'), 'primary', profileCreate, 'plus')));
    c1.appendChild(h('div', { class: 'note mt8', text: t('settings.profilesNote') }));
    out.push(c1);
    return out;
  }

  // ── Extensions ────────────────────────────────────────────────
  async function extCmd(cmd) {
    if (S.busy.ext) return;
    S.busy.ext = cmd.action; render();
    try {
      const r = await call('extensions.cmd', cmd);
      if (r && r.ok && Array.isArray(r.items)) S.ext = r;
      else if (r) errToast(r);
      else toast(t('toast.actionFailed'), 'error');
    } catch (_) { toast(t('toast.actionFailed'), 'error'); }
    finally { S.busy.ext = ''; requestRender(false); }
  }
  async function extReload() {
    const r = await call('extensions.list');
    if (r && r.ok) S.ext = r; else if (r) S.extLoadError = r.error || '';
    requestRender(false);
  }
  function secExtensions() {
    const ext = S.ext; const out = [];
    if (!ext) { out.push(h('div', { class: 'note', html: S.extLoadError ? esc(S.extLoadError) : `<span class="spinner"></span> ${esc(t('settings.loading'))}` })); return out; }
    const items = ext.items || [];
    const busy = !!S.busy.ext;
    const c1 = PU.card({ title: t('extensions.title'), icon: 'puzzle', desc: t('extensions.apisNote') });
    const loaded = items.filter((e) => e.loaded).length;
    c1.appendChild(h('div', { class: 'kv-inline' },
      h('span', null, h('b', { text: t('settings.extInstalled') }), String(items.length)),
      h('span', null, h('b', { text: t('settings.extLoaded') }), String(loaded)),
      h('span', null, h('b', { text: t('settings.extRuntime') }), String(ext.runtimeLoaded || 0))
    ));
    const acts = h('div', { class: 'setting-actions mt8' },
      btn(t('extensions.installFolder'), '', () => extCmd({ action: 'installFolder' }), 'folder'),
      btn(t('extensions.installCrx'), '', () => extCmd({ action: 'installCrx' }), 'upload'),
      btn(t('extensions.installCws'), '', () => extCmd({ action: 'installCws' }), 'globe'),
      btn(t('extensions.updateAll'), '', () => extCmd({ action: 'updateAll' }), 'refresh')
    );
    if (busy) acts.prepend(h('span', { class: 'spinner' }));
    c1.appendChild(acts);
    if (ext.supportedApis) c1.appendChild(h('div', { class: 'note mt8', text: String(ext.supportedApis) }));
    out.push(c1);
    if (!items.length) {
      const e = PU.card({ title: t('settings.extList'), icon: 'layers' });
      e.appendChild(h('div', { class: 'empty sm' }, h('div', { class: 'big', html: PG.icon('puzzle', 30) }), h('div', { class: 'note', text: t('extensions.emptyHint') })));
      out.push(e); return out;
    }
    for (const e of items) {
      const card = h('section', { class: 'card' });
      const badges = [];
      if (!e.enabled) badges.push(h('span', { class: 'badge', text: t('extensions.badge.disabled') }));
      else if (e.loaded) badges.push(h('span', { class: 'badge ok', text: t('extensions.badge.loaded') }));
      else badges.push(h('span', { class: 'badge err-soft', text: t('extensions.badge.notLoaded') }));
      if (e.partial) badges.push(h('span', { class: 'badge warn', text: t('extensions.badge.partial') }));
      if (e.compatible === false) badges.push(h('span', { class: 'badge err-soft', text: t('extensions.badge.incompatible') }));
      badges.push(h('span', { class: 'badge', text: t(`extensions.source.${e.source || 'folder'}`) }));
      card.appendChild(h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '12px' } },
        h('div', { class: 'ic-box', html: PG.icon('puzzle', 18) }),
        h('div', { style: { flex: '1 1 auto', minWidth: '0' } },
          h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } }, h('b', { text: e.name || e.id }), h('span', { class: 'note mono', text: e.version ? `v${e.version}` : '' }), ...badges),
          e.description ? h('div', { class: 'note mt8', text: e.description }) : null,
          (e.permissions && e.permissions.length) || (e.hostPermissions && e.hostPermissions.length) ? h('div', { class: 'note mt8' }, h('b', { text: `${t('extensions.permissionsLabel')}: ` }), [...(e.permissions || []), ...(e.hostPermissions || [])].join(', ')) : null,
          (e.warnings && e.warnings.length) ? h('div', { class: 'banner warn mt8', html: `${PG.icon('alert', 15)}<span class="grow">${esc(e.warnings.join(' · '))}</span>` }) : null,
          (!e.loaded && e.loadError) ? h('div', { class: 'banner err mt8', html: `${PG.icon('alert', 15)}<span class="grow">${esc(`${t('extensions.loadErrorLabel')}: ${e.loadError}`)}</span>` }) : null
        )
      ));
      const act = h('div', { class: 'setting-actions mt8' });
      if (e.enabled) act.appendChild(btn(t('extensions.disable'), 'sm', () => extCmd({ action: 'disable', id: e.id }), 'pause'));
      else act.appendChild(btn(t('extensions.enable'), 'sm', () => extCmd({ action: 'enable', id: e.id }), 'play'));
      act.appendChild(btn(t('extensions.update'), 'sm', () => extCmd({ action: 'update', id: e.id }), 'refresh'));
      act.appendChild(btn(t('extensions.options'), 'sm', () => extCmd({ action: 'openOptions', id: e.id }), 'settings'));
      act.appendChild(btn(t('extensions.remove'), 'sm danger', () => extCmd({ action: 'remove', id: e.id }), 'trash'));
      card.appendChild(act);
      card.appendChild(h('div', { class: 'mt8' }, toggleRow(t('extensions.privateAllowed'), t('extensions.privateHint'), !!e.privateAllowed, (v) => extCmd({ action: 'setPrivate', id: e.id, value: !!v }))));
      out.push(card);
    }
    return out;
  }

  // ── Updates ───────────────────────────────────────────────────
  function upd() { return S.upd || (S.state && S.state.updates) || {}; }
  async function updState() {
    const r = await call('updates.state');
    if (r && r.ok) S.upd = r.state;
    scheduleRender();
  }
  async function updCmd(action) {
    if (S.busy.upd) return;
    const feed = String((cur().updates || {}).feedUrl || '').trim();
    if (action === 'check' && feed && !/^https:\/\//i.test(feed)) { toast(t('settings.updateFeedInvalid'), 'error'); return; }
    S.busy.upd = action; render();
    try {
      let r;
      if (action === 'check') r = await call('updates.check', {});
      else if (action === 'download') r = await call('updates.download', {});
      else if (action === 'install') r = await call('updates.install', {});
      if (!r) { toast(t('toast.actionFailed'), 'error'); return; }
      if (!r.ok) { toast(r.error || t('toast.actionFailed'), 'error'); }
      else if (action === 'check') {
        if (r.updateAvailable) toast(t('settings.updateAvailable', { version: r.latest ? r.latest.version : '' }), 'ok');
        else toast(t('settings.updateUpToDate'));
      } else if (action === 'download') toast(t('settings.updateDownloaded'), 'ok');
      else if (action === 'install') toast(t('settings.updateInstalling'));
    } finally { S.busy.upd = ''; const s = await call('updates.state'); if (s && s.ok) S.upd = s.state; requestRender(false); }
  }
  async function updSkip(version) {
    const r = await call('updates.skip', { version });
    if (!r || !r.ok) { errToast(r); return; }
    const s = await call('updates.state'); if (s && s.ok) S.upd = s.state;
    requestRender(true);
  }
  function secUpdates() {
    const st = S.state; const s = cur(); const u = upd(); const conf = s.updates || {};
    const out = [];
    const c1 = PU.card({ title: t('settings.updates'), icon: 'refresh', desc: t('settings.updatesDesc') });
    c1.appendChild(inputRow(t('settings.updateFeed'), t('settings.updateFeedDesc'), conf.feedUrl || '', 'https://example.com/pelix-update.json', async (v, input) => {
      const val = String(v || '').trim();
      if (val && !/^https:\/\/[^\s]+$/i.test(val)) { toast(t('settings.updateFeedInvalid'), 'error'); input.value = conf.feedUrl || ''; return; }
      const ok = await sv('updates.feedUrl', val);
      if (ok) await updState();
    }, { mono: true }));
    c1.appendChild(toggleRow(t('settings.updateAuto'), t('settings.updateAutoDesc'), conf.autoCheck === true, (v) => sv('updates.autoCheck', !!v)));
    c1.appendChild(h('div', { class: 'kv-inline mt8' },
      h('span', null, h('b', { text: t('settings.updateCurrent') }), String(u.currentVersion || '')),
      h('span', null, h('b', { text: t('settings.updateLastCheck') }), u.lastCheck ? PG.formatDate(u.lastCheck) : t('settings.never'))
    ));
    const busy = S.busy.upd || '';
    const actions = h('div', { class: 'setting-actions mt8' },
      btn(t('settings.updateCheck'), 'primary', () => updCmd('check'), 'refresh'),
      (u.latest && u.latest.url) ? btn(t('settings.updateDownload'), '', () => updCmd('download'), 'download') : null,
      u.downloaded ? btn(t('settings.updateInstall'), 'primary', () => updCmd('install'), 'play') : null
    );
    if (busy) actions.prepend(h('span', { class: 'spinner' }));
    c1.appendChild(actions);
    if (!u.feedConfigured) c1.appendChild(h('div', { class: 'banner info mt8', html: `${PG.icon('info', 16)}<span class="grow">${esc(t('settings.updateNoFeed'))}</span>` }));
    if (u.latest) {
      const l = u.latest;
      const box = h('div', { class: 'card', style: { marginTop: '12px', background: 'color-mix(in srgb, var(--surface2) 40%, transparent)' } });
      box.appendChild(h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } }, h('b', { text: `${t('settings.updateLatest')}: ${l.version}` }), u.skippedVersion === l.version ? h('span', { class: 'badge', text: t('settings.updateSkipped') }) : null));
      if (l.publishedAt) box.appendChild(h('div', { class: 'note mt8', text: PG.formatDate(Date.parse(l.publishedAt) || l.publishedAt) }));
      if (l.notes) box.appendChild(h('div', { class: 'note mt8', style: { whiteSpace: 'pre-wrap' }, text: l.notes }));
      if (u.skippedVersion !== l.version) box.appendChild(h('div', { class: 'mt8' }, btn(t('settings.updateSkip'), 'sm', () => updSkip(l.version), 'x')));
      c1.appendChild(box);
    }
    if (u.downloaded) {
      const d = u.downloaded;
      c1.appendChild(h('div', { class: 'banner ok mt12', html: `${PG.icon('check', 16)}<span class="grow">${esc(t('settings.updateReady', { version: d.version || '' }))}</span>` }));
    }
    c1.appendChild(h('div', { class: 'note mt8', text: t('settings.updateNote') }));
    out.push(c1);
    return out;
  }

  // ── Language ──────────────────────────────────────────────────
  async function setLanguage(v) {
    if (v === (cur().language || 'ru')) return;
    const ok = await sv('language', v);
    if (!ok) return;
    toast(t('settings.langChanged'));
  }
  function secLanguage() {
    const s = cur();
    const out = [];
    const c1 = PU.card({ title: t('settings.language'), icon: 'globe', desc: t('settings.languageDesc') });
    c1.appendChild(selectRow(t('settings.interfaceLanguage'), t('settings.interfaceLanguageDesc'), s.language || 'ru', [
      { value: 'ru', label: t('settings.langRu') }, { value: 'en', label: t('settings.langEn') }
    ], setLanguage));
    c1.appendChild(h('div', { class: 'note mt8', text: t('settings.languageNote') }));
    out.push(c1);
    return out;
  }

  // ── About ─────────────────────────────────────────────────────
  function secAbout() {
    const st = S.state; const app = st.app || {}; const v = app.versions || {};
    const out = [];
    const c1 = PU.card({ title: t('settings.about'), icon: 'info' });
    c1.appendChild(h('img', { class: 'logo-about', src: 'pelix://assets/brand/pelix-logo-compact.png', alt: 'PELIX' }));
    c1.appendChild(h('div', { class: 'desc', text: t('settings.aboutDesc', { version: app.version || '' }) }));
    const dl = h('dl', { class: 'about-grid' },
      h('dt', { text: t('settings.aboutVersion') }), h('dd', { text: String(app.version || '') }),
      h('dt', { text: 'Electron' }), h('dd', { text: String(v.electron || '') }),
      h('dt', { text: 'Chromium' }), h('dd', { text: String(v.chrome || '') }),
      h('dt', { text: 'Node.js' }), h('dd', { text: String(v.node || '') }),
      h('dt', { text: t('settings.aboutProfile') }), h('dd', { text: String(st.profile.name || '') }),
      h('dt', { text: t('settings.aboutUserData') }), h('dd', { text: String((st.paths && st.paths.userData) || '') })
    );
    c1.appendChild(dl);
    c1.appendChild(h('div', { class: 'setting-actions mt12' },
      btn(t('settings.openLogs'), '', async () => { const r = await call('shell.openDir', { target: 'logs' }); if (r && !r.ok) errToast(r); }, 'folder'),
      btn(t('settings.openUserData'), '', async () => { const r = await call('shell.openDir', { target: 'userData' }); if (r && !r.ok) errToast(r); }, 'folder'),
      btn(t('settings.openProfile'), '', async () => { const r = await call('shell.openDir', { target: 'profile' }); if (r && !r.ok) errToast(r); }, 'folder')
    ));
    c1.appendChild(h('div', { class: 'note mt12', text: t('settings.aboutLicense') }));
    c1.appendChild(h('div', { class: 'note mt8', text: t('settings.aboutPrivacy') }));
    out.push(c1);
    return out;
  }

  // ── Build & render ────────────────────────────────────────────
  const BUILDERS = {
    appearance: secAppearance, layout: secLayout, start: secStart, modules: secModules, privacy: secPrivacy, downloads: secDownloads,
    startup: secStartup, performance: secPerformance, game: secGame, hotkeys: secHotkeys, passwords: secPasswords, backups: secBackups,
    profiles: secProfiles, extensions: secExtensions, updates: secUpdates, language: secLanguage, about: secAbout
  };
  function renderNav() {
    const nav = clear($('setNav'));
    for (const s of SECTIONS) {
      nav.appendChild(h('a', {
        href: `#${s.id}`, class: s.id === S.section ? 'active' : '', onClick: (e) => { e.preventDefault(); if (s.id !== S.section) showSection(s.id); else window.scrollTo(0, 0); }
      }, h('span', { class: 'ic', html: PG.icon(s.icon, 16) }), h('span', { text: t(`settings.nav.${s.id}`) })));
    }
  }
  function render() {
    const st = S.state; if (!st || !S.body) return;
    renderNav();
    const y = window.scrollY;
    stopLivePreviews();
    clear(S.body);
    const wrap = h('div', { class: 'section active' });
    try {
      const parts = (BUILDERS[S.section] || secAppearance)() || [];
      for (const el of parts) if (el) wrap.appendChild(el);
    } catch (err) {
      wrap.appendChild(h('div', { class: 'banner err', text: String((err && err.message) || err) }));
    }
    S.body.appendChild(wrap);
    PU.fillIcons(wrap);
    startLivePreviews();
    window.scrollTo(0, y);
  }

  // ── Lifecycle ─────────────────────────────────────────────────
  (async function main() {
    const st = await PG.init({ active: 'settings', titleKey: 'settings.title' });
    if (!st) return;
    S.state = st; S.body = $('setBody'); S.nav = $('setNav');
    if (window.PGSounds) window.PGSounds.configure(st.settings, st.game);
    updateLine();
    S.section = sectionFromHash();
    render();
    ensureLoaded(S.section);
    PG.onState = (state) => {
      S.state = state; S.upd = state.updates || S.upd;
      if (window.PGSounds) window.PGSounds.configure(state.settings, state.game);
      updateLine();
      if (S.section === 'extensions' && !S.ext) ensureLoaded('extensions');
      scheduleRender();
    };
    PG.onLang = () => { updateLine(); requestRender(true); };
    // Interface sounds for settings controls: buttons click, switches toggle, preview buttons only preview.
    document.addEventListener('click', (e) => {
      const snd = window.PGSounds; if (!snd || !e.target || !e.target.closest) return;
      const el = e.target.closest('button, .swatch, .media-card');
      if (!el || el.disabled || el.classList.contains('snd-prev') || el.closest('.modal')) return;
      snd.play('click');
    });
    document.addEventListener('change', (e) => {
      const tgt = e.target; const snd = window.PGSounds;
      if (!snd || !tgt || tgt.tagName !== 'INPUT' || tgt.type !== 'checkbox') return;
      snd.play(tgt.checked ? 'toggleOn' : 'toggleOff');
    });
    document.addEventListener('visibilitychange', () => { if (S.liveSync) S.liveSync(); });
    window.addEventListener('pagehide', stopLivePreviews);
    window.addEventListener('pagehide', () => { if (S.capture) stopCapture(false); });
    window.addEventListener('beforeunload', () => { if (S.capture) call('hotkeys.capture', { active: false }).catch(() => {}); });
  })();
})();
