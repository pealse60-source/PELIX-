/* PELIX — new tab page: full-bleed crimson-eclipse art, icon-only left rail, clock + weather panel,
   centered brand hero, search with engine picker, chamfered brand tiles and a wide music player
   pinned to the bottom. */
(function () {
  'use strict';
  const { h, t, icon, clear, call, btn, promptForm, toast, fillIcons } = window.PU;
  const PG = window.PG;
  const NM = window.PGNewtab;
  const $ = (id) => document.getElementById(id);
  const BUILTIN_WALLPAPERS = ['crimson-abyss', 'carbon-pulse', 'ember-horizon', 'graphite-grid'];
  const LIVE_WALLPAPERS = ['eclipse', 'mist', 'grid', 'ash'];
  const NAV = [
    ['newtab', 'home', 'nav.newtab'],
    ['history', 'history', 'nav.history'],
    ['bookmarks', 'bookmark', 'nav.bookmarks'],
    ['downloads', 'download', 'nav.downloads'],
    ['passwords', 'key', 'nav.passwords']
  ];
  const BLOCKS = [
    ['showClock', 'settings.showClock'],
    ['showDate', 'settings.showDate'],
    ['showWeather', 'settings.showWeather'],
    ['showWorkspaces', 'settings.showWorkspaces'],
    ['showBanner', 'newtab.blockBanner'],
    ['showSearch', 'newtab.blockSearch'],
    ['showMusic', 'newtab.blockMusic'],
    ['showTop', 'newtab.blockTop'],
    ['showAddTile', 'newtab.blockAddTile']
  ];
  // Free-editor objects that can be deleted: their key maps to the visibility switch that hides them.
  const OBJECT_BLOCK = {
    top: 'showTop', clock: 'showClock', greet: 'showClock', date: 'showDate', weekday: 'showDate', weather: 'showWeather',
    eye: 'showBanner', wordmark: 'showBanner', search: 'showSearch', music: 'showMusic', 'tile-add': 'showAddTile'
  };
  const PANEL_KEYS = ['clock', 'greet', 'date', 'weekday', 'weather'];
  const GROUP_KEYS = ['tiles', 'panel'];
  // Whole-block handles: every tile in the grid and the clock/weather panel. Their transform sits on the
  // container, so all members move and scale together, while each member keeps its own free transform.
  const FREE_GROUPS = [
    ['tiles', '#ntTiles', 'freeLabelTiles'],
    ['panel', '#ntHero', 'freeLabelPanel']
  ];
  const FREE_FIXED = [
    ['top', '#ntTop', 'freeLabelTop'],
    ['clock', '#ntClock', 'freeLabelClock'],
    ['greet', '#ntGreet', 'freeLabelGreet'],
    ['date', '#ntDate', 'freeLabelDate'],
    ['weekday', '#ntWeekday', 'freeLabelWeekday'],
    ['weather', '#ntWeather', 'freeLabelWeather'],
    ['eye', '#ntEye', 'freeLabelEye'],
    ['wordmark', '#ntWordmark', 'freeLabelWordmark'],
    ['search', '.nt-search-wrap', 'freeLabelSearch'],
    ['music', '#ntWMusic', 'freeLabelMusic']
  ];
  const S = {
    state: null, engine: '', engineTouched: false, engineMenuOpen: false, menuOpen: false,
    dragIdx: -1, weather: null, weatherLoading: false, clockTimer: null, particleKey: '',
    game: null, muSig: '', uiSig: '',
    ntEdit: false, ntSel: '', ntDragId: null, ntResizing: null,
    freeSel: '', freeSig: '', freeHudSel: '', freeLoop: 0
  };

  // Brand marks for site tiles, keyed by hostname. All SVG here is static, trusted markup.
  const BRAND_SVG = {
    youtube: '<svg viewBox="0 0 48 48"><rect x="4" y="10" width="40" height="28" rx="8" fill="#ff1e2d"/><path d="M20 17.5v13l11-6.5z" fill="#fff"/></svg>',
    discord: '<svg viewBox="0 0 48 48"><rect x="3" y="5" width="42" height="38" rx="11" fill="#5865f2"/><path d="M17.2 15.6c4.4-1.6 9.2-1.6 13.6 0l.9-2 3 .9c2 3.3 3 7.4 2.8 11.8-1.7 3.4-4.8 5.9-8.7 6.8l-1.7-2.6c.9-.4 1.7-.8 2.4-1.4-4.1 1.7-9 1.7-13.1 0 .8.6 1.6 1 2.4 1.4l-1.7 2.6c-3.9-.9-7-3.4-8.7-6.8-.2-4.4.8-8.5 2.8-11.8l3-.9z" fill="#fff"/><circle cx="18" cy="25" r="2.3" fill="#5865f2"/><circle cx="30" cy="25" r="2.3" fill="#5865f2"/></svg>',
    steam: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#10161f"/><circle cx="24" cy="24" r="20" fill="none" stroke="#66c0f4" stroke-opacity=".5" stroke-width="1.6"/><circle cx="30.5" cy="18" r="6.4" fill="none" stroke="#fff" stroke-width="3.2"/><circle cx="30.5" cy="18" r="2.4" fill="#66c0f4"/><path d="M7 28.5l10 4.2" stroke="#fff" stroke-width="4.4" stroke-linecap="round"/><circle cx="18.5" cy="33.2" r="5" fill="#66c0f4"/><path d="M10.5 29.8l7.6 3.1" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>',
    twitch: '<svg viewBox="0 0 48 48"><path d="M8 7h32a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H29l-8 8v-8H8a4 4 0 0 1-4-4V11a4 4 0 0 1 4-4z" fill="#a970ff"/><path d="M18 15.5h3.6v10H18zm8.4 0H30v10h-3.6z" fill="#fff"/></svg>',
    vk: '<svg viewBox="0 0 48 48"><rect x="3" y="5" width="42" height="38" rx="10" fill="#0077ff"/><path d="M25.2 33.2c-10 0-15.8-6.8-16-18.2h5c.2 8.4 4 12 7 12.7V15h4.8v7.4c2.8-.4 5.6-3.4 6.6-7.4h4.8c-.8 5-3.8 8-6 9.4 2.2 1.2 5.6 3.8 6.8 8.8h-5.2c-1-3.6-3.6-6.2-7.6-6.6v6.6z" fill="#fff"/></svg>',
    spotify: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#1ed760"/><path d="M12.4 18.8c7.8-2.4 16.4-1.6 23 2.2M14 25.2c6.4-1.8 13.4-1.2 18.8 1.8M15.6 31.4c5-1.4 10.4-1 14.8 1.4" fill="none" stroke="#06140a" stroke-width="3.8" stroke-linecap="round"/></svg>',
    yandex: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#fff"/><path d="M28.4 10.4H32.6V37.6H28.2V27L22 37.6H17.2L24.4 26.2C21.4 25.2 19.4 22.6 19.4 18.8C19.4 13.6 22.8 10.4 28.4 10.4ZM27.4 14.6C24.8 14.6 23.4 16 23.4 19C23.4 21.8 24.8 23.2 27.4 23.2H28.4V14.6Z" fill="#fc3f1d"/></svg>',
    google: '<svg viewBox="0 0 48 48"><path fill="#4285f4" d="M43.2 24.4c0-1.5-.2-3-.4-4.4H24v8.4h10.8a9.2 9.2 0 0 1-4 6v5h6.4c3.8-3.4 6-8.6 6-15z"/><path fill="#34a853" d="M24 44c5.4 0 10-1.8 13.2-4.8l-6.4-5c-1.8 1.2-4 2-6.8 2-5.2 0-9.6-3.6-11.2-8.2H6.2v5.2A20 20 0 0 0 24 44z"/><path fill="#fbbc05" d="M12.8 28c-.4-1.2-.6-2.6-.6-4s.2-2.8.6-4v-5.2H6.2a20 20 0 0 0 0 18.4z"/><path fill="#ea4335" d="M24 12c3 0 5.6 1 7.6 3l5.6-5.6A20 20 0 0 0 6.2 14.8V20h6.6C14.4 15.6 18.8 12 24 12z"/></svg>',
    gmail: '<svg viewBox="0 0 48 48"><rect x="4" y="9" width="40" height="30" rx="6" fill="#fff"/><path d="M5 14.6V37a2.6 2.6 0 0 0 2.6 2.6H13V20.4L24 29l11-8.6V39.6h5.4A2.6 2.6 0 0 0 43 37V14.6L24 29z" fill="#ea4335"/><path d="M5.6 12.8 24 26.8l18.4-14" fill="none" stroke="#ea4335" stroke-width="3.6"/></svg>',
    github: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#fff"/><path d="M24 9.2a15.2 15.2 0 0 0-4.8 29.6c.8.2 1-.4 1-.8v-2.8c-4.2 1-5.2-1.8-5.2-1.8-.6-1.8-1.6-2.2-1.6-2.2-1.4-1 .2-1 .2-1 1.6.2 2.4 1.6 2.4 1.6 1.4 2.4 3.8 1.8 4.6 1.4.2-1 .6-1.8 1-2.2-3.4-.4-7-1.8-7-7.6 0-1.6.6-3 1.6-4.2-.2-.4-.8-2 .2-4.2 0 0 1.2-.4 4.2 1.6a14.4 14.4 0 0 1 7.6 0c3-2 4.2-1.6 4.2-1.6 1 2.2.4 3.8.2 4.2 1 1.2 1.6 2.6 1.6 4.2 0 5.8-3.6 7.2-7 7.6.6.4 1 1.4 1 2.8v4.4c0 .4.2 1 1 .8A15.2 15.2 0 0 0 24 9.2z" fill="#0d0e12"/></svg>',
    minecraft: '<svg viewBox="0 0 48 48"><rect x="5" y="5" width="38" height="38" rx="5" fill="#7a4a22"/><rect x="5" y="5" width="38" height="14" fill="#57a83b"/><path d="M5 19h38" stroke="#2f6b1f" stroke-width="2.4"/><rect x="12" y="23" width="8" height="8" fill="#93602f"/><rect x="27" y="27" width="9" height="8" fill="#5c3417"/><rect x="22" y="8" width="4" height="4" fill="#8ee065"/><rect x="34" y="11" width="4" height="4" fill="#8ee065"/><rect x="9" y="10" width="3" height="3" fill="#3e8a27"/></svg>',
    netflix: '<svg viewBox="0 0 48 48"><rect x="4" y="4" width="40" height="40" rx="7" fill="#0b0305"/><path d="M15 8h6l12 32h-6z" fill="#8b0e17"/><rect x="14" y="8" width="7" height="32" fill="#e50914"/><rect x="27" y="8" width="7" height="32" fill="#e50914"/><path d="M14 8h7l13 32h-7z" fill="#b20710"/><path d="M14 8h7v32h-7z" fill="#e50914"/><path d="M27 8h7v32h-7z" fill="#e50914"/></svg>',
    wikipedia: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#f8f8f6"/><text x="24" y="33" text-anchor="middle" font-family="Georgia, \'Times New Roman\', serif" font-size="28" font-weight="700" fill="#141414">W</text></svg>',
    habr: '<svg viewBox="0 0 48 48"><rect x="4" y="4" width="40" height="40" rx="10" fill="#ff7a00"/><text x="24" y="33" text-anchor="middle" font-family="Arial, sans-serif" font-size="27" font-weight="900" fill="#fff">H</text></svg>',
    telegram: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#2aabee"/><path d="M10.4 23.6l25.2-9.8c1.2-.4 2.2.2 1.8 1.8l-4.2 20.2c-.4 1.4-1.2 1.8-2.6 1.2l-7.2-5.4-3.4 3.2c-.4.4-.8.8-1.4.8l.6-7.6 13.8-12.4c.6-.6-.2-.8-.8-.4l-17 10.8-7.2-2.2c-1.6-.6-1.6-1.6.4-2.2z" fill="#fff"/></svg>',
    ozon: '<svg viewBox="0 0 48 48"><rect x="4" y="4" width="40" height="40" rx="10" fill="#005bff"/><text x="24" y="33" text-anchor="middle" font-family="Arial, sans-serif" font-size="27" font-weight="900" fill="#fff">O</text></svg>',
    pikabu: '<svg viewBox="0 0 48 48"><rect x="4" y="4" width="40" height="40" rx="10" fill="#2b7de9"/><text x="24" y="33" text-anchor="middle" font-family="Arial, sans-serif" font-size="27" font-weight="900" fill="#fff">P</text></svg>'
  };
  const BRAND_HOSTS = [
    [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'youtube'],
    [/(^|\.)discord\.(com|gg)$/, 'discord'],
    [/(^|\.)steampowered\.com$|(^|\.)steamcommunity\.com$/, 'steam'],
    [/(^|\.)twitch\.tv$/, 'twitch'],
    [/(^|\.)vk\.com$|(^|\.)vk\.ru$/, 'vk'],
    [/(^|\.)spotify\.com$/, 'spotify'],
    [/(^|\.)ya\.ru$|(^|\.)yandex\.[a-z.]+$/, 'yandex'],
    [/(^|\.)mail\.google\.com$|(^|\.)gmail\.com$/, 'gmail'],
    [/(^|\.)google\.[a-z.]+$/, 'google'],
    [/(^|\.)github\.com$/, 'github'],
    [/(^|\.)minecraft\.net$/, 'minecraft'],
    [/(^|\.)netflix\.com$/, 'netflix'],
    [/(^|\.)wikipedia\.org$/, 'wikipedia'],
    [/(^|\.)habr\.com$/, 'habr'],
    [/(^|\.)t\.me$|(^|\.)telegram\.(org|me)$/, 'telegram'],
    [/(^|\.)ozon\.ru$/, 'ozon'],
    [/(^|\.)pikabu\.ru$/, 'pikabu']
  ];

  function settings() { return (S.state && S.state.settings) || {}; }
  function clampPct(v) { return Math.max(0, Math.min(100, Number(v) || 0)); }
  function focusSearch() { const q = $('ntQuery'); if (q) { try { q.focus(); q.select(); } catch (_) {} } }
  function toastFail(r) { toast((r && r.error) || t('toast.actionFailed'), 'error'); }
  function setVar(el, name, value) { if (el && el.style && el.style.setProperty) el.style.setProperty(name, value); }
  function withVar(el, name, value) { setVar(el, name, value); return el; }
  function motionAllowed() {
    // The browser's own animation setting (theme.animations → body.no-anim set by applyTheme) is the
    // single source of truth. The OS-level prefers-reduced-motion flag is intentionally NOT consulted:
    // on Windows it is often enabled globally (VisualFXSetting=3) and used to disable every animation
    // in PELIX, including the cursor-following eye, even though the in-app setting says "full".
    return !document.body.classList.contains('no-anim');
  }

  // ── Eye cursor tracking (lerped CSS vars read by the eye layers in internal.css) ──
  // Two speeds: the outer tilt/rings lag slightly behind the cursor (--ex/--ey) while the iris and
  // glint dart ahead of it (--ix/--iy) like a real gaze; when the pointer rests, the eye slowly
  // looks around on its own and comes back to life the moment the cursor moves again.
  const EYE = { tx: 0, ty: 0, x: 0, y: 0, ix: 0, iy: 0, raf: 0, bound: false, lastMove: 0, lastStep: 0, wake: 0,
    vx: 0, vy: 0, lastT: 0, mx: 0, my: 0, microAt: 0 };
  const EYE_LEAD = 0.09;      // gaze anticipates a moving cursor a little, like smooth pursuit
  const EYE_MICRO = 0.045;    // micro-saccades keep the gaze alive while it holds a point
  const EYE_IDLE_MS = 1600;
  function applyEye() {
    const eye = $('ntEye');
    const nt = $('nt');
    const ex = EYE.x.toFixed(4), ey = EYE.y.toFixed(4);
    const ix = EYE.ix.toFixed(4), iy = EYE.iy.toFixed(4);
    const look = Math.min(1, Math.hypot(EYE.ix, EYE.iy)).toFixed(3);
    if (eye) {
      setVar(eye, '--ex', ex); setVar(eye, '--ey', ey);
      setVar(eye, '--ix', ix); setVar(eye, '--iy', iy);
      setVar(eye, '--look', look);
    }
    if (nt) { setVar(nt, '--px', ix); setVar(nt, '--py', iy); }
  }
  function eyeWakeLater() {
    if (EYE.wake) return;
    const tick = () => {
      EYE.wake = 0;
      if (document.hidden || !motionAllowed()) return;
      const idleFor = performance.now() - (EYE.lastMove || 0);
      if (idleFor < EYE_IDLE_MS + 150) { EYE.wake = setTimeout(tick, Math.max(60, EYE_IDLE_MS + 150 - idleFor)); return; }
      if (!EYE.raf) EYE.raf = requestAnimationFrame(eyeStep);
    };
    EYE.wake = setTimeout(tick, EYE_IDLE_MS + 150);
  }
  function eyeStep(now) {
    EYE.raf = 0;
    if (!motionAllowed()) {
      EYE.x = EYE.y = EYE.ix = EYE.iy = EYE.tx = EYE.ty = 0;
      applyEye();
      return;
    }
    const time = typeof now === 'number' ? now : performance.now();
    const idleFor = Math.max(0, time - (EYE.lastMove || 0));
    const drifting = idleFor > EYE_IDLE_MS;
    // Idle wandering barely moves the gaze: ~22 fps is plenty and saves battery.
    if (drifting && EYE.lastStep && time - EYE.lastStep < 45) { EYE.raf = requestAnimationFrame(eyeStep); return; }
    EYE.lastStep = time;
    let gx = EYE.tx, gy = EYE.ty;
    if (drifting) {
      const k = Math.min(1, (idleFor - EYE_IDLE_MS) / 1500);
      gx = EYE.tx * (1 - k * 0.5) + (Math.sin(time / 2100) * 0.26 + Math.sin(time / 4700) * 0.1) * k;
      gy = EYE.ty * (1 - k * 0.5) + (Math.cos(time / 1700) * 0.18 + Math.sin(time / 3900) * 0.08) * k;
      gx = Math.max(-1, Math.min(1, gx)); gy = Math.max(-1, Math.min(1, gy));
    }
    if (!drifting) {
      // Pursuit speed fades when the cursor stops, so the gaze settles exactly on the point.
      EYE.vx *= 0.88; EYE.vy *= 0.88;
      // Real eyes look at a point, then jump to it: a fast saccade for a far target, a soft settle near it.
      // A small random offset every 1.4–3 s mimics the micro-saccades of a resting eye.
      if (time > EYE.microAt) {
        EYE.mx = (Math.random() * 2 - 1) * EYE_MICRO;
        EYE.my = (Math.random() * 2 - 1) * EYE_MICRO * 0.7;
        EYE.microAt = time + 1400 + Math.random() * 1600;
      }
      const leadX = Math.max(-0.25, Math.min(0.25, EYE.vx * EYE_LEAD));
      const leadY = Math.max(-0.25, Math.min(0.25, EYE.vy * EYE_LEAD));
      gx = Math.max(-1, Math.min(1, gx + leadX + EYE.mx));
      gy = Math.max(-1, Math.min(1, gy + leadY + EYE.my));
    }
    const dx = gx - EYE.x, dy = gy - EYE.y;
    const idx = gx - EYE.ix, idy = gy - EYE.iy;
    const far = Math.hypot(dx, dy) > 0.28;
    const outerK = far ? 0.3 : 0.11;
    const irisK = far ? 0.48 : 0.14;
    EYE.x += dx * outerK; EYE.y += dy * (outerK + 0.01);
    EYE.ix += idx * irisK; EYE.iy += idy * (irisK - 0.02);
    const done = !drifting && Math.abs(dx) < 0.0015 && Math.abs(dy) < 0.0015 && Math.abs(idx) < 0.0015 && Math.abs(idy) < 0.0015;
    if (done) { EYE.x = gx; EYE.y = gy; EYE.ix = gx; EYE.iy = gy; }
    applyEye();
    if (!done) EYE.raf = requestAnimationFrame(eyeStep);
    else eyeWakeLater();
  }
  function eyeKick() {
    if (!EYE.raf) EYE.raf = requestAnimationFrame(eyeStep);
  }
  function eyeTarget(e) {
    const eye = $('ntEye');
    const r = eye ? eye.getBoundingClientRect() : null;
    if (!r || !r.width || !r.height) return;
    // Full deflection within ~0.42 of the smaller viewport side: the eye visibly follows the cursor
    // across the whole page instead of only nudging near the viewport edges.
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const reach = Math.max(170, Math.min(window.innerWidth, window.innerHeight) * 0.42);
    EYE.tx = Math.max(-1, Math.min(1, ((e.clientX - cx) / reach) * 1.65));
    EYE.ty = Math.max(-1, Math.min(1, ((e.clientY - cy) / reach) * 1.65));
    // Cursor speed (px/ms) feeds the pursuit lead so fast moves are met, not chased.
    const now = performance.now();
    if (EYE.hasLast && EYE.lastT) {
      const dt = Math.max(8, now - EYE.lastT);
      EYE.vx = EYE.vx * 0.55 + ((e.clientX - EYE.lx) / dt) * 0.45;
      EYE.vy = EYE.vy * 0.55 + ((e.clientY - EYE.ly) / dt) * 0.45;
    }
    EYE.lx = e.clientX; EYE.ly = e.clientY; EYE.hasLast = true;
    EYE.lastT = now;
    EYE.lastMove = performance.now();
    eyeWakeLater();
    eyeKick();
  }
  function eyeReset() {
    EYE.tx = 0; EYE.ty = 0; EYE.vx = 0; EYE.vy = 0; EYE.mx = 0; EYE.my = 0;
    EYE.lastMove = performance.now();
    if (motionAllowed()) { eyeWakeLater(); eyeKick(); }
  }
  function bindEyeTracking() {
    if (!EYE.bound) {
      EYE.bound = true;
      document.addEventListener('pointermove', (e) => {
        if (!motionAllowed()) { if (EYE.x !== 0 || EYE.y !== 0) eyeReset(); return; }
        eyeTarget(e);
      }, { passive: true });
      // Also follow the cursor after scrolling or when the page appears under a resting pointer.
      document.addEventListener('pointerover', (e) => { if (motionAllowed() && e && typeof e.clientX === 'number') eyeTarget(e); }, { passive: true });
      document.addEventListener('pointerdown', (e) => { if (motionAllowed() && e && typeof e.clientX === 'number') eyeTarget(e); }, { passive: true });
      // Scrolling content under a still pointer changes what the eye should look at; re-aim at the
      // last known pointer position so the gaze stays truthful.
      document.addEventListener('scroll', () => {
        if (!motionAllowed() || !EYE.hasLast) return;
        eyeTarget({ clientX: EYE.lx, clientY: EYE.ly });
      }, { capture: true, passive: true });
      document.documentElement.addEventListener('pointerleave', () => { if (motionAllowed()) eyeReset(); });
      window.addEventListener('blur', () => { if (motionAllowed()) eyeReset(); });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        if (motionAllowed()) { if (!EYE.raf) { EYE.raf = requestAnimationFrame(eyeStep); } }
      });
    }
    if (!motionAllowed()) {
      if (EYE.wake) { clearTimeout(EYE.wake); EYE.wake = 0; }
      EYE.x = 0; EYE.y = 0; EYE.ix = 0; EYE.iy = 0; EYE.tx = 0; EYE.ty = 0;
    }
    applyEye();
  }

  // ── Background & effects ──────────────────────────────────────
  function wallpaperSpec() {
    const s = settings();
    if (!(s.modules && s.modules.wallpaper)) return null;
    const w = (s.startPage && s.startPage.wallpaper) || {};
    if (w.type === 'none') return null;
    if (w.type === 'live' && LIVE_WALLPAPERS.includes(w.value)) return { live: true, scene: w.value };
    if (w.type === 'builtin' && BUILTIN_WALLPAPERS.includes(w.value)) return { url: `pelix://assets/wallpapers/${w.value}.png` };
    if (w.type === 'custom') {
      const list = (S.state.media && S.state.media.wallpapers) || [];
      const f = list.find((x) => x.file === w.value);
      if (f) return { url: f.url, custom: true, video: /\.(mp4|webm|m4v)$/i.test(f.file || f.name || '') };
    }
    return null;
  }
  // Live wallpapers keep running only when the new tab is visible, not in Game Mode (if pause is on),
  // the Wallpaper and Animations modules are on and animations are not switched off.
  function liveAllowed(s, spec) {
    if (!spec || !spec.live) return false;
    if (document.hidden) return false;
    if (S.game && S.game.active && (s.gameMode ? s.gameMode.pauseWallpaper !== false : true)) return false;
    if (s.modules && s.modules.animations === false) return false;
    if (s.theme && s.theme.animations === 'off') return false;
    return true;
  }
  function stopLive() {
    if (S.live && S.live.pl) S.live.pl.stop();
  }
  function dropLive() {
    stopLive();
    if (S.live && S.live.canvas && S.live.canvas.parentNode) S.live.canvas.parentNode.removeChild(S.live.canvas);
    S.live = null;
  }
  function dropVideo() {
    if (S.video && S.video.el) { try { S.video.el.pause(); S.video.el.removeAttribute('src'); S.video.el.load(); } catch (_) {} if (S.video.el.parentNode) S.video.el.parentNode.removeChild(S.video.el); }
    S.video = null;
  }
  function ensureLive(bg, scene, fps, tint) {
    const key = `${scene}:${fps}:${tint || ''}`;
    const host = window.PGLiveWall;
    if (!host) return null;
    if (!S.live || S.live.key !== key) {
      dropLive();
      const canvas = document.createElement('canvas');
      canvas.className = 'nt-live'; canvas.setAttribute('aria-hidden', 'true');
      bg.appendChild(canvas);
      S.live = { key, canvas, pl: host.player(canvas, scene, { fps, tint }) };
    } else if (S.live.pl && typeof S.live.pl.setTint === 'function') {
      S.live.pl.setTint(tint);
    }
    return S.live;
  }
  function applyBg() {
    const s = settings();
    const sp = s.startPage || {};
    const w = sp.wallpaper || {};
    const spec = wallpaperSpec();
    const bg = $('ntBg');
    // Tear down the previous media layer when the wallpaper kind or source changed.
    const kind = spec ? (spec.live ? `live:${spec.scene}` : spec.video ? `video:${spec.url}` : `img:${spec.url}`) : 'none';
    if (S.bgKind !== kind) {
      S.bgKind = kind;
      if (!spec || !spec.live) dropLive();
      if (!spec || !spec.video) dropVideo();
      if (!spec || spec.live || spec.video) { bg.style.backgroundImage = ''; bg.dataset.img = ''; }
    }
    if (spec && spec.live) {
      const fps = w.fps === 60 ? 60 : 30;
      const tint = (typeof w.tint === 'string' && w.tint) ? w.tint : ((s.theme && s.theme.accent) || '#ff2a3d');
      const live = ensureLive(bg, spec.scene, fps, tint);
      if (live) live.pl.setFps(fps);
      bg.classList.add('on');
      document.body.classList.remove('nt-plain');
    } else if (spec && spec.video) {
      if (!S.video || S.video.key !== spec.url) {
        dropVideo();
        const v = document.createElement('video');
        v.className = 'nt-vid'; v.muted = true; v.defaultMuted = true; v.loop = true; v.autoplay = true; v.playsInline = true;
        v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
        v.src = spec.url;
        bg.appendChild(v);
        S.video = { key: spec.url, el: v };
      }
      bg.classList.add('on');
      document.body.classList.remove('nt-plain');
    } else if (spec) {
      const img = `url("${String(spec.url).replace(/"/g, '%22')}")`;
      if (bg.dataset.img !== img) { bg.style.backgroundImage = img; bg.dataset.img = img; }
      bg.classList.add('on');
      document.body.classList.remove('nt-plain');
    } else {
      bg.classList.remove('on');
      bg.style.backgroundImage = ''; bg.dataset.img = '';
      document.body.classList.add('nt-plain');
    }
    // Play / pause the animated layer according to visibility, Game Mode and module gates.
    if (S.live && S.live.pl) {
      if (liveAllowed(s, spec)) S.live.pl.start(); else S.live.pl.stop();
    }
    if (S.video && S.video.el) {
      const play = !document.hidden && !(S.game && S.game.active && (s.gameMode ? s.gameMode.pauseWallpaper !== false : true)) && !!spec && !!spec.video;
      try { if (play) { if (S.video.el.paused) S.video.el.play().catch(() => {}); } else if (!S.video.el.paused) S.video.el.pause(); } catch (_) {}
    }
    setVar($('nt'), '--nt-dim', String(typeof w.dim === 'number' ? w.dim : 0.42));
    const effects = sp.effects || {};
    const effectsOn = !!(s.modules && s.modules.effects);
    $('ntGlow').classList.toggle('on', !!spec && effectsOn && !!effects.glow);
    // Particles
    const wantParticles = !!spec && effectsOn && !!effects.particles && !!(s.modules && s.modules.animations) && !(s.theme && s.theme.animations === 'off');
    const host = $('ntParticles');
    const key = wantParticles ? 'on' : 'off';
    if (key !== S.particleKey) {
      S.particleKey = key;
      clear(host);
      if (wantParticles) {
        for (let i = 0; i < 18; i++) {
          const p = document.createElement('i');
          p.style.left = `${Math.round((i * 37 + 11) % 100)}%`;
          setVar(p, '--x', p.style.left);
          setVar(p, '--y', `${20 + ((i * 23) % 70)}%`);
          p.style.animationDuration = `${8 + (i % 7) * 1.7}s`;
          p.style.animationDelay = `${-((i * 1.3) % 9)}s`;
          p.style.opacity = String(0.18 + (i % 4) * 0.08);
          p.style.background = i % 3 === 0 ? 'var(--accent)' : 'var(--accent2)';
          host.appendChild(p);
        }
      }
    }
  }

  // ── Left icon rail ────────────────────────────────────────────
  function ntLayout() { return NM.normalize(settings().layout || {}); }
  function setLocalNtLayout(lay) {
    const st = S.state; if (!st) return;
    if (!st.settings) st.settings = {};
    if (!st.settings.layout) st.settings.layout = {};
    const l = st.settings.layout;
    l.newtabMain = lay.main.slice(); l.newtabFoot = lay.foot.slice();
    l.newtabSizes = Object.assign({}, lay.sizes); l.newtabSize = lay.size;
    if (lay.free !== undefined) l.newtabFree = Object.assign({}, lay.free);
    l.newtabLayoutVersion = NM.LAYOUT_VERSION;
  }
  function saveNtLayout(patch) {
    return call('newtab.layout', patch || {}).then((res) => {
      if (res && res.ok && res.layout) {
        setLocalNtLayout(res.layout); renderNav(); renderNtEditBar();
        applyFreeTransforms(); syncFreeLayer(true);
        return res.layout;
      }
      if (S.state) { renderNav(); renderNtEditBar(); }
      return null;
    });
  }
  function ntCommit(patch) {
    return saveNtLayout(patch).then((lay) => { if (!lay && S.state) { renderNav(); renderNtEditBar(); } return lay; });
  }

  // ── Start-page appearance: silhouettes & global sizes of tiles / clock panel, block visibility ──
  function appearance() {
    const sp = settings().startPage || {};
    return NM.sanitizeAppearance({
      tileShape: sp.tileShape, tileSize: sp.tileSize, panelShape: sp.panelShape, panelSize: sp.panelSize,
      showAddTile: sp.showAddTile, showBanner: sp.showBanner, showSearch: sp.showSearch, showMusic: sp.showMusic, showTop: sp.showTop
    });
  }
  function shapeClass(shape) { return `shape-${NM.sanitizeShape(shape)}`; }
  function shapeName(shape) {
    const s = NM.sanitizeShape(shape);
    return t(`newtab.shape${s.charAt(0).toUpperCase()}${s.slice(1)}`);
  }
  function tileSizeName(size) {
    const s = NM.TILE_SIZES.indexOf(size) >= 0 ? size : 'm';
    return t(`newtab.tileSize${s.toUpperCase()}`);
  }
  function effectiveTileShape(tile, ap) {
    const fallback = NM.sanitizeShape(ap && ap.tileShape, 'cut');
    const own = tile && tile.shape;
    return own && NM.SHAPES.indexOf(own) >= 0 ? own : fallback;
  }
  function applyBlocks() {
    const st = S.state; if (!st) return;
    const sp = (st.settings && st.settings.startPage) || {};
    const top = $('ntTop'); if (top) top.hidden = sp.showTop === false;
    const sw = $('ntSearchWrap'); if (sw) sw.hidden = sp.showSearch === false;
    const mus = $('ntWMusic'); if (mus) mus.hidden = sp.showMusic === false;
    const hero = $('ntHero');
    if (hero) {
      const mods = (st.settings && st.settings.modules) || {};
      const anyHero = sp.showClock !== false || sp.showDate !== false || (sp.showWeather !== false && !!mods.weather);
      hero.hidden = !anyHero;
    }
  }
  /** Re-render the given sections immediately and keep the onState signatures in sync (optimistic UI). */
  function refreshSections(keys) {
    if (!S.state) return;
    applyBlocks();
    const sigs = sectionSigs(S.state);
    for (const key of keys || []) {
      if (!(key in sigs)) continue;
      SIGS[key] = sigs[key];
      if (key === 'blocks') continue;
      if (key === 'tiles' && S.dragIdx >= 0) continue;
      renderSection(key, S.state);
    }
    applyBlocks();
    applyFreeTransforms();
    syncFreeLayer(true);
    renderNtEditBar();
  }
  function applyAppearanceLocal(patch, reset) {
    const st = S.state; if (!st) return NM.DEFAULT_APPEARANCE;
    if (!st.settings) st.settings = {};
    const sp = st.settings.startPage || (st.settings.startPage = {});
    const raw = {};
    for (const k of NM.APPEARANCE_KEYS) raw[k] = sp[k];
    const cur = NM.sanitizeAppearance(raw);
    const next = reset
      ? NM.sanitizeAppearance(Object.assign({}, NM.DEFAULT_APPEARANCE, patch || {}))
      : NM.sanitizeAppearance(Object.assign({}, cur, patch || {}));
    for (const k of NM.APPEARANCE_KEYS) sp[k] = next[k];
    return next;
  }
  /** Which sections need a rebuild for an appearance patch (blocks visibility is always synced by refreshSections). */
  function sectionsForAppearance(patch, reset) {
    if (reset) return ['hero', 'banner', 'tiles', 'top'];
    const p = patch || {};
    const out = [];
    if ('panelShape' in p || 'panelSize' in p) out.push('hero');
    if ('showBanner' in p) out.push('banner');
    if ('tileShape' in p || 'tileSize' in p || 'showAddTile' in p) out.push('tiles');
    if ('showTop' in p) out.push('top');
    return out;
  }
  async function saveAppearance(patch, opts) {
    const st = S.state; if (!st) return null;
    const sp = st.settings.startPage || (st.settings.startPage = {});
    const before = {};
    for (const k of NM.APPEARANCE_KEYS) before[k] = sp[k];
    const next = applyAppearanceLocal(patch, opts && opts.reset);
    const keys = sectionsForAppearance(patch, opts && opts.reset);
    refreshSections(keys);
    const payload = Object.assign({}, patch || {});
    if (opts && opts.reset) payload.reset = true;
    let r = null;
    try { r = await call('newtab.appearance', payload); } catch (_) { r = null; }
    if (!r || !r.ok) {
      const sp2 = (S.state && S.state.settings && S.state.settings.startPage) || {};
      for (const k of NM.APPEARANCE_KEYS) { if (before[k] === undefined) delete sp2[k]; else sp2[k] = before[k]; }
      refreshSections(sectionsForAppearance({}, true));
      toastFail(r);
      return null;
    }
    const saved = NM.sanitizeAppearance(r.appearance || next);
    const st2 = S.state;
    if (st2) {
      const sp2 = st2.settings.startPage || (st2.settings.startPage = {});
      let diff = false;
      for (const k of NM.APPEARANCE_KEYS) { if (sp2[k] !== saved[k]) { sp2[k] = saved[k]; diff = true; } }
      if (diff) refreshSections(sectionsForAppearance(patch, opts && opts.reset));
      else { applyBlocks(); renderNtEditBar(); }
    }
    return saved;
  }
  async function setBlock(key, next) {
    const st = S.state; if (!st) return false;
    const sp = st.settings.startPage || (st.settings.startPage = {});
    const prev = sp[key] !== false;
    const value = !!next;
    if (prev === value) return true;
    sp[key] = value;
    const keys = [];
    if (key === 'showWorkspaces') keys.push('top');
    else if (key === 'showClock' || key === 'showDate' || key === 'showWeather') keys.push('hero');
    else if (key === 'showBanner') keys.push('banner');
    else if (key === 'showAddTile') keys.push('tiles');
    keys.push('blocks');
    refreshSections(keys);
    if (key === 'showWeather' && value && !S.weather && weatherEnabled()) loadWeather(false);
    let r = null;
    try { r = await call('settings.set', { path: `startPage.${key}`, value }); } catch (_) { r = null; }
    if (!r || !r.ok) {
      sp[key] = prev;
      refreshSections(keys);
      toastFail(r);
      return false;
    }
    return true;
  }
  function toggleNtBlock(key) {
    const st = S.state; if (!st) return false;
    const sp = st.settings.startPage || {};
    return setBlock(key, sp[key] === false);
  }

  // ── Free-form new tab objects: drag and resize every widget, stored in layout.newtabFree ──
  function ntFree() { return ntLayout().free || {}; }
  function ntFreeEntry(key) {
    const e = ntFree()[key];
    return e ? { x: e.x, y: e.y, s: e.s } : { x: 0, y: 0, s: 1 };
  }
  function freeTileKey(el, idx) {
    if (el.classList.contains('nt-tile-add')) return 'tile-add';
    const raw = String(el.dataset.tileId || `i${idx}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || `i${idx}`;
    return `tile:${raw}`;
  }
  function tileIndexByKey(key) {
    if (!key || key.indexOf('tile:') !== 0) return -1;
    const els = document.querySelectorAll('#ntTiles .nt-tile');
    for (let i = 0; i < els.length; i++) {
      if (els[i].classList.contains('nt-tile-add')) continue;
      if (freeTileKey(els[i], i) === key) return i;
    }
    return -1;
  }
  function freeZoom() {
    try {
      const z = Number(getComputedStyle(document.body).zoom);
      return Number.isFinite(z) && z > 0 ? z : 1;
    } catch (_) { return 1; }
  }
  function freeNodes() {
    const out = [];
    const push = (key, el, label) => {
      if (!el || el.hidden) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width && !rect.height) return;
      out.push({ key, el, label: label || key, rect });
    };
    for (const [key, sel, labelKey] of FREE_GROUPS) push(key, document.querySelector(sel), t(`newtab.${labelKey}`));
    for (const [key, sel, labelKey] of FREE_FIXED) push(key, document.querySelector(sel), t(`newtab.${labelKey}`));
    document.querySelectorAll('#ntTiles .nt-tile').forEach((el, idx) => {
      if (el.classList.contains('nt-tile-add')) { push('tile-add', el, t('newtab.tileAdd')); return; }
      const first = String(el.title || '').split('\n')[0].trim();
      push(freeTileKey(el, idx), el, first || t('newtab.tileEdit'));
    });
    return out;
  }
  function freeLabel(key) {
    const hit = freeNodes().find((n) => n.key === key);
    return hit ? hit.label : key;
  }
  function applyFreeOne(el, entry) {
    if (!el || !el.style) return;
    if (!entry || (!entry.x && !entry.y && entry.s === 1)) {
      el.style.removeProperty('transform');
      el.style.removeProperty('transform-origin');
      el.removeAttribute('data-nt-free');
      return;
    }
    el.style.setProperty('transform', `translate(${entry.x}px, ${entry.y}px) scale(${entry.s})`, 'important');
    el.style.setProperty('transform-origin', 'center center', 'important');
    el.setAttribute('data-nt-free', '1');
  }
  function applyFreeTransforms() {
    if (!S.state) return;
    const free = ntFree();
    for (const [key, sel] of FREE_GROUPS) applyFreeOne(document.querySelector(sel), free[key]);
    for (const [key, sel] of FREE_FIXED) applyFreeOne(document.querySelector(sel), free[key]);
    document.querySelectorAll('#ntTiles .nt-tile').forEach((el, idx) => applyFreeOne(el, free[freeTileKey(el, idx)]));
  }
  function setFreeLocal(key, entry) {
    const free = Object.assign({}, ntFree());
    if (!entry || (!entry.x && !entry.y && entry.s === 1)) delete free[key];
    else free[key] = { x: Math.round(entry.x), y: Math.round(entry.y), s: Math.round(entry.s * 100) / 100 };
    const lay = ntLayout();
    setLocalNtLayout({ main: lay.main, foot: lay.foot, sizes: lay.sizes, size: lay.size, free });
    return free;
  }
  function commitFree(prev) {
    const lay = ntLayout();
    return ntCommit({ free: lay.free }).then((saved) => {
      if (!saved) {
        const cur = ntLayout();
        setLocalNtLayout({ main: cur.main, foot: cur.foot, sizes: cur.sizes, size: cur.size, free: prev });
        applyFreeTransforms();
        toastFail({ error: t('toast.actionFailed') });
      }
      renderNtEditBar(); syncFreeLayer(true);
      return saved;
    });
  }
  function updateFreeBoxes(layer, nodes) {
    const boxes = new Map();
    layer.querySelectorAll('.nt-free-box').forEach((b) => boxes.set(b.dataset.key, b));
    const lr = layer.getBoundingClientRect();
    const z = freeZoom();
    for (const n of nodes) {
      const b = boxes.get(n.key);
      if (!b) continue;
      // The editor polls every frame; writing the same four declarations again would force a style
      // recalc for each box, so only touched values are committed.
      const setPx = (prop, v) => { if (b.style[prop] !== v) b.style[prop] = v; };
      setPx('left', `${Math.round((n.rect.left - lr.left) / z)}px`);
      setPx('top', `${Math.round((n.rect.top - lr.top) / z)}px`);
      setPx('width', `${Math.round(n.rect.width / z)}px`);
      setPx('height', `${Math.round(n.rect.height / z)}px`);
      b.classList.toggle('sel', S.freeSel === n.key);
    }
  }
  function renderFreeHud(layer) {
    let hud = layer.querySelector('.nt-free-hud');
    if (!S.freeSel) {
      if (hud) hud.remove();
      S.freeHudSel = '';
      return;
    }
    const key = S.freeSel;
    const fe = ntFreeEntry(key);
    const label = freeLabel(key);
    const ap = appearance();
    const isTile = key.indexOf('tile:') === 0;
    const isGroup = GROUP_KEYS.indexOf(key) >= 0;
    const isPanel = !isGroup && PANEL_KEYS.indexOf(key) >= 0;
    const canDelete = isTile || !!OBJECT_BLOCK[key];
    const tIdx = isTile ? tileIndexByKey(key) : -1;
    const tl = isTile && tIdx >= 0 ? tileList()[tIdx] : null;
    const effShape = isPanel ? ap.panelShape : (tl ? effectiveTileShape(tl, ap) : '');
    const extra = isTile ? (tl ? `${tl.size}|${tl.shape}|${effShape}` : '') : (isGroup ? 'group' : (isPanel ? ap.panelShape : ''));
    const sig = [PG.lang, key, label, Math.round(fe.s * 100), extra, canDelete ? '1' : '0'].join('|');
    if (hud && S.freeHudSel === sig) return;
    S.freeHudSel = sig;
    if (!hud) { hud = h('div', { class: 'nt-free-hud', id: 'ntFreeHud' }); layer.appendChild(hud); }
    clear(hud);
    hud.appendChild(h('span', { class: 'nte-selinfo', text: t('newtab.freeSelected', { name: label, n: Math.round(fe.s * 100) }) }));
    if (isTile) {
      hud.appendChild(h('button', {
        class: 'nte-btn', type: 'button', 'data-nte': 'obj-size',
        title: `${t('newtab.tileResize')}${tl ? ` · ${tileSizeName(tl.size)}` : ''}`,
        'aria-label': t('newtab.tileResize'), html: PG.icon('maximize', 12)
      }));
      hud.appendChild(h('button', {
        class: 'nte-btn', type: 'button', 'data-nte': 'obj-shape', title: t('newtab.tileShapeHint'),
        'aria-label': t('newtab.tileShape')
      }, icon('diamond', 12), h('span', { text: shapeName(effShape) })));
    } else if (isPanel) {
      hud.appendChild(h('button', {
        class: 'nte-btn', type: 'button', 'data-nte': 'obj-shape', title: t('newtab.panelShapeHint'),
        'aria-label': t('newtab.panelShape')
      }, icon('diamond', 12), h('span', { text: shapeName(ap.panelShape) })));
    }
    hud.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'free-dec', title: t('newtab.editResize'), text: '\u2212' }));
    hud.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'free-inc', title: t('newtab.editResize'), text: '+' }));
    hud.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'free-reset', title: t('newtab.freeResetObj'), 'aria-label': t('newtab.freeResetObj'), html: PG.icon('refresh', 12) }));
    if (canDelete) {
      hud.appendChild(h('button', {
        class: 'nte-btn danger', type: 'button', 'data-nte': 'obj-del',
        title: t('newtab.freeDeleteObj'), 'aria-label': t('newtab.freeDeleteObj'), html: PG.icon('trash', 12)
      }));
    }
  }
  function syncFreeLayer(force) {
    const layer = $('ntFreeLayer'); if (!layer) return;
    if (!S.ntEdit) {
      layer.hidden = true;
      if (S.freeSig) { clear(layer); S.freeSig = ''; }
      S.freeHudSel = '';
      return;
    }
    layer.hidden = false;
    const nodes = freeNodes();
    if (S.freeSel && !nodes.some((n) => n.key === S.freeSel)) S.freeSel = '';
    const sig = nodes.map((n) => `${n.key}\u0001${n.label}`).join('\u0002');
    if (force || sig !== S.freeSig) {
      clear(layer); S.freeSig = sig; S.freeHudSel = '';
      for (const n of nodes) {
        const isGroup = GROUP_KEYS.indexOf(n.key) >= 0;
        const box = h('div', {
          class: `nt-free-box${isGroup ? ' is-group' : ''}`, dataset: { key: n.key }, title: n.label,
          onPointerdown: (e) => { if (!isGroup) startFreeDrag(e, n.key); }
        },
          isGroup
            ? h('div', {
              class: 'nt-free-group-bar', title: n.label,
              onPointerdown: (e) => startFreeDrag(e, n.key)
            },
              h('span', { class: 'nt-free-grip', 'aria-hidden': 'true' }),
              h('span', { class: 'nt-free-group-name', text: n.label })
            )
            : h('span', { class: 'nt-free-tag', text: n.label }),
          h('button', {
            class: 'nt-free-resize', type: 'button', title: t('newtab.editResize'), 'aria-label': t('newtab.editResize'),
            onPointerdown: (e) => startFreeResize(e, n.key)
          })
        );
        layer.appendChild(box);
      }
    }
    updateFreeBoxes(layer, nodes);
    renderFreeHud(layer);
  }
  function freeLoop() {
    S.freeLoop = 0;
    if (!S.ntEdit) return;
    syncFreeLayer(false);
    S.freeLoop = requestAnimationFrame(freeLoop);
  }
  function ensureFreeLoop() {
    if (S.ntEdit && !S.freeLoop) S.freeLoop = requestAnimationFrame(freeLoop);
  }
  function clampFreeOffset(v) { return Math.max(-NM.FREE_MAX_OFFSET, Math.min(NM.FREE_MAX_OFFSET, v)); }
  function clampFreeScale(v) { return Math.round(Math.max(NM.FREE_MIN_SCALE, Math.min(NM.FREE_MAX_SCALE, v)) * 100) / 100; }
  function startFreeDrag(e, key) {
    if (!S.ntEdit || !key) return;
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest('.nt-free-resize')) return;
    e.preventDefault(); e.stopPropagation();
    const node = freeNodes().find((n) => n.key === key); if (!node) return;
    const z = freeZoom();
    S.freeSel = key;
    renderNtEditBar(); syncFreeLayer(false);
    const el = node.el, start = ntFreeEntry(key), sx = e.clientX, sy = e.clientY;
    let cur = { x: start.x, y: start.y, s: start.s }, moved = false, raf = 0;
    const box = (e.currentTarget && e.currentTarget.closest && e.currentTarget.closest('.nt-free-box')) || e.currentTarget;
    if (box) box.classList.add('dragging');
    const move = (ev) => {
      const nx = Math.round(clampFreeOffset(start.x + (ev.clientX - sx) / z));
      const ny = Math.round(clampFreeOffset(start.y + (ev.clientY - sy) / z));
      if (nx === cur.x && ny === cur.y) return;
      cur = { x: nx, y: ny, s: start.s }; moved = true;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; applyFreeOne(el, cur); });
    };
    const up = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      if (raf) cancelAnimationFrame(raf);
      if (box) box.classList.remove('dragging');
      applyFreeOne(el, cur);
      if (moved) {
        const prev = Object.assign({}, ntFree());
        const free = setFreeLocal(key, cur);
        applyFreeTransforms(); syncFreeLayer(true);
        commitFree(prev);
      } else { renderNtEditBar(); syncFreeLayer(false); }
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  }
  function startFreeResize(e, key) {
    if (!S.ntEdit || !key) return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const node = freeNodes().find((n) => n.key === key); if (!node) return;
    S.freeSel = key;
    renderNtEditBar(); syncFreeLayer(false);
    const el = node.el, start = ntFreeEntry(key), sx = e.clientX, sy = e.clientY;
    const startW = Math.max(1, node.rect.width);
    let cur = { x: start.x, y: start.y, s: start.s }, moved = false, raf = 0;
    const move = (ev) => {
      const delta = (ev.clientX - sx) + (ev.clientY - sy) * 0.25;
      const ns = clampFreeScale(start.s * ((startW + delta) / startW));
      if (ns === cur.s) return;
      cur = { x: start.x, y: start.y, s: ns }; moved = true;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; applyFreeOne(el, cur); });
    };
    const up = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      if (raf) cancelAnimationFrame(raf);
      applyFreeOne(el, cur);
      if (moved) {
        const prev = Object.assign({}, ntFree());
        const free = setFreeLocal(key, cur);
        applyFreeTransforms(); syncFreeLayer(true);
        commitFree(prev);
      } else { renderNtEditBar(); syncFreeLayer(false); }
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  }
  function ntScaleFree(key, s) {
    const cur = ntFreeEntry(key);
    const prev = Object.assign({}, ntFree());
    setFreeLocal(key, { x: cur.x, y: cur.y, s: clampFreeScale(s) });
    applyFreeTransforms(); syncFreeLayer(true); renderNtEditBar();
    commitFree(prev);
  }
  function ntResetFreeObject(key) {
    const prev = Object.assign({}, ntFree());
    setFreeLocal(key, null);
    applyFreeTransforms(); syncFreeLayer(true); renderNtEditBar();
    commitFree(prev);
  }
  async function deleteFreeObject(key) {
    if (!key) return;
    if (key.indexOf('tile:') === 0) {
      const idx = tileIndexByKey(key);
      if (idx >= 0) await removeTile(idx);
      return;
    }
    if (key === 'clock') {
      // Deleting the clock panel hides the whole panel (clock + date + weather); each block can be
      // restored separately from the edit bar or Settings → Start page blocks.
      S.freeSel = '';
      await setBlock('showClock', false);
      await setBlock('showDate', false);
      await setBlock('showWeather', false);
      return;
    }
    S.freeSel = '';
    const block = OBJECT_BLOCK[key];
    if (block) await setBlock(block, false);
  }
  function ntEditBits(id) {
    if (!S.ntEdit) return [];
    const hideTitle = t('newtab.editHide');
    return [
      h('span', { class: 'nte-x', 'data-nte': 'hide', title: hideTitle, 'aria-label': hideTitle, html: PG.icon('x', 9) }),
      h('span', { class: 'nte-grip', 'data-nte': 'resize', title: t('newtab.editResize'), draggable: 'false' })
    ];
  }
  function renderNav() {
    const nav = $('ntNav'); if (!nav) return;
    const lay = ntLayout();
    if (S.ntSel && NM.isHidden(lay, S.ntSel)) S.ntSel = '';
    clear(nav);
    nav.classList.toggle('nt-editing', !!S.ntEdit);
    nav.setAttribute('aria-label', t('newtab.navAria'));
    nav.appendChild(h('a', { class: 'nt-brand', href: 'pelix://newtab/', title: t('nav.newtab'), onClick: (e) => { e.preventDefault(); if (S.ntEdit) return; focusSearch(); } },
      h('img', { src: 'pelix://assets/brand/pelix-logo-compact.png', alt: t('app.name'), draggable: 'false' }),
      h('b', { text: t('app.name') })
    ));
    const items = h('div', { class: 'nt-nav-items', 'data-nt-zone': 'main' });
    const foot = h('div', { class: 'nt-nav-foot', 'data-nt-zone': 'foot' });
    let order = 0;
    const makeItem = (id) => {
      order += 1;
      const sz = NM.sizeOf(lay, id);
      const label = t(NM.keyFor(id));
      const active = id === 'newtab';
      const editing = !!S.ntEdit;
      const cls = `nt-nav-item${active ? ' active' : ''}${editing ? ' nte-item' : ''}${editing && S.ntSel === id ? ' sel' : ''}`;
      const style = { width: `${sz}px`, height: `${sz}px`, borderRadius: `${Math.round(sz * 0.27)}px` };
      const kids = [icon(NM.ICON[id], Math.round(sz * 0.48)), h('span', { text: label })];
      let el;
      if (id === 'more') {
        el = h('button', {
          class: cls, type: 'button', 'data-nt-id': id, title: label, 'aria-label': label, style,
          'aria-haspopup': 'menu', 'aria-expanded': S.menuOpen ? 'true' : 'false', draggable: editing ? 'true' : 'false',
          onClick: (e) => { if (S.ntEdit) { e.preventDefault(); return; } S.menuOpen = !S.menuOpen; renderMoreMenu(); }
        }, ...kids);
        el.id = 'ntNavMore';
      } else {
        el = h('a', {
          class: cls, 'data-nt-id': id, href: `pelix://${id}/`, title: label, 'aria-label': label, style,
          'aria-current': active ? 'page' : undefined, draggable: editing ? 'true' : 'false',
          onClick: (e) => { e.preventDefault(); if (S.ntEdit) return; if (active) { focusSearch(); return; } PG.go(`pelix://${id}/`); }
        }, ...kids);
      }
      setVar(el, '--i', String(order));
      setVar(el, '--nt-ic', `${Math.round(sz * 0.48)}px`);
      if (editing) for (const b of ntEditBits(id)) el.appendChild(b);
      return el;
    };
    for (const id of lay.main) items.appendChild(makeItem(id));
    if (!lay.main.length && S.ntEdit) items.appendChild(h('span', { class: 'nte-empty', text: t('newtab.editDropHere') }));
    for (const id of lay.foot) foot.appendChild(makeItem(id));
    if (!lay.foot.length && S.ntEdit) foot.appendChild(h('span', { class: 'nte-empty', text: t('newtab.editDropHere') }));
    nav.appendChild(items);
    nav.appendChild(foot);
    nav.appendChild(h('div', { class: 'nt-nav-menu', id: 'ntMoreMenu', role: 'menu', hidden: true }));
    renderMoreMenu();
  }
  function renderNtEditBar() {
    const bar = $('ntEditBar'); if (!bar) return;
    bar.hidden = !S.ntEdit;
    if (!S.ntEdit || !S.state) { clear(bar); return; }
    const lay = ntLayout();
    if (S.ntSel && NM.isHidden(lay, S.ntSel)) S.ntSel = '';
    clear(bar);
    bar.appendChild(h('span', { class: 'nte-title' }, icon('layout', 14), h('b', { text: t('newtab.editTitle') })));
    bar.appendChild(h('span', { class: 'nte-hint', text: t('newtab.editHint') }));
    bar.appendChild(h('span', { class: 'nte-spacer' }));
    if (S.ntSel && !NM.isHidden(lay, S.ntSel)) {
      const n = NM.sizeOf(lay, S.ntSel);
      bar.appendChild(h('span', { class: 'nte-selinfo', text: t('newtab.editSelected', { name: t(NM.keyFor(S.ntSel)), n }) }));
      bar.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'size-dec', title: t('newtab.editResize'), text: '−' }));
      bar.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'size-inc', title: t('newtab.editResize'), text: '+' }));
      bar.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'hide-sel', title: t('newtab.editHide'), html: PG.icon('x', 12) }));
      bar.appendChild(h('span', { class: 'nte-sep' }));
    }
    const hidden = NM.ALL.filter((id) => NM.isHidden(lay, id));
    if (hidden.length) {
      bar.appendChild(h('span', { class: 'nte-hidden-label', text: t('newtab.editHidden') }));
      for (const id of hidden) {
        bar.appendChild(h('button', { class: 'nte-add', type: 'button', 'data-nte': 'add', 'data-nt-id': id, title: t('newtab.editAdd') },
          icon(NM.ICON[id], 13), h('span', { text: t(NM.keyFor(id)) })));
      }
      bar.appendChild(h('span', { class: 'nte-sep' }));
    }
    bar.appendChild(h('span', { class: 'nte-sep' }));
    const ap = appearance();
    bar.appendChild(h('span', { class: 'nte-hidden-label', text: t('newtab.editTiles') }));
    bar.appendChild(h('button', {
      class: 'nte-btn', type: 'button', 'data-nte': 'tile-shape', 'data-shape': ap.tileShape,
      title: t('newtab.tileShapeHint'), 'aria-label': t('newtab.tileShape')
    }, icon('diamond', 12), h('span', { text: shapeName(ap.tileShape) })));
    bar.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'tile-size-dec', title: t('newtab.sizeLess'), 'aria-label': t('newtab.sizeLess'), text: '−' }));
    bar.appendChild(h('span', { class: 'nte-val', 'data-val': 'tile-size', text: `${ap.tileSize}%` }));
    bar.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'tile-size-inc', title: t('newtab.sizeMore'), 'aria-label': t('newtab.sizeMore'), text: '+' }));
    bar.appendChild(h('span', { class: 'nte-sep' }));
    bar.appendChild(h('span', { class: 'nte-hidden-label', text: t('newtab.editPanel') }));
    bar.appendChild(h('button', {
      class: 'nte-btn', type: 'button', 'data-nte': 'panel-shape', 'data-shape': ap.panelShape,
      title: t('newtab.panelShapeHint'), 'aria-label': t('newtab.panelShape')
    }, icon('diamond', 12), h('span', { text: shapeName(ap.panelShape) })));
    bar.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'panel-size-dec', title: t('newtab.sizeLess'), 'aria-label': t('newtab.sizeLess'), text: '−' }));
    bar.appendChild(h('span', { class: 'nte-val', 'data-val': 'panel-size', text: `${ap.panelSize}%` }));
    bar.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'panel-size-inc', title: t('newtab.sizeMore'), 'aria-label': t('newtab.sizeMore'), text: '+' }));
    bar.appendChild(h('span', { class: 'nte-sep' }));
    bar.appendChild(h('span', { class: 'nte-hidden-label', text: t('newtab.editBlocks') }));
    const sp = settings().startPage || {};
    for (const [key, labelKey] of BLOCKS) {
      const on = sp[key] !== false;
      bar.appendChild(h('button', {
        class: `nte-toggle${on ? ' on' : ''}`, type: 'button', 'data-nte': 'block', 'data-block': key,
        'aria-pressed': on ? 'true' : 'false', title: t(labelKey), text: t(labelKey)
      }));
    }
    bar.appendChild(h('span', { class: 'nte-sep' }));
    bar.appendChild(h('button', { class: 'nte-btn', type: 'button', 'data-nte': 'reset', title: t('newtab.editResetTitle') },
      icon('refresh', 12), h('span', { text: t('newtab.editReset') })));
    bar.appendChild(h('button', { class: 'nte-btn primary', type: 'button', 'data-nte': 'done' },
      icon('check', 12), h('span', { text: t('newtab.editDone') })));
  }
  function setNtEdit(on) {
    const next = !!on;
    if (S.ntEdit === next) { if (next) { renderNav(); renderNtEditBar(); applyFreeTransforms(); syncFreeLayer(true); ensureFreeLoop(); } return; }
    S.ntEdit = next;
    if (!next) { S.ntSel = ''; S.freeSel = ''; S.ntDragId = null; S.ntResizing = null; clearNtDrop(); if (S.freeLoop) { cancelAnimationFrame(S.freeLoop); S.freeLoop = 0; } }
    if (next && S.menuOpen) { S.menuOpen = false; renderMoreMenu(); }
    if (next) { S.engineMenuOpen = false; renderEngines(); }
    const root = $('nt');
    if (root) root.classList.toggle('nt-editing', next);
    document.body.classList.toggle('nt-editing', next);
    renderNav();
    renderNtEditBar();
    applyFreeTransforms();
    syncFreeLayer(true);
    if (next) ensureFreeLoop();
  }
  function ntHideItem(id) {
    const lay = ntLayout();
    if (S.ntSel === id) S.ntSel = '';
    const main = lay.main.filter((x) => x !== id), foot = lay.foot.filter((x) => x !== id);
    setLocalNtLayout({ main, foot, sizes: lay.sizes, size: lay.size });
    renderNav(); renderNtEditBar();
    ntCommit({ main, foot });
  }
  function ntAddItem(id) {
    const lay = ntLayout();
    if (!NM.isHidden(lay, id)) return;
    const main = lay.main.slice(), foot = lay.foot.slice();
    if (NM.zoneOf(id) === 'foot') foot.push(id); else main.push(id);
    setLocalNtLayout({ main, foot, sizes: lay.sizes, size: lay.size });
    S.ntSel = id;
    renderNav(); renderNtEditBar();
    ntCommit({ main, foot });
  }
  function ntSetSize(id, size, commit) {
    const lay = ntLayout();
    const sizes = Object.assign({}, lay.sizes);
    const clamped = NM.clampSize(size);
    if (clamped === lay.size) delete sizes[id]; else sizes[id] = clamped;
    setLocalNtLayout({ main: lay.main, foot: lay.foot, sizes, size: lay.size });
    renderNav(); renderNtEditBar();
    if (commit) ntCommit({ sizes });
  }
  function ntReset() { S.ntSel = ''; S.freeSel = ''; S.ntDragId = null; clearNtDrop(); ntCommit({ reset: true }); }
  function ntStartResize(e, id) {
    if (!S.ntEdit) return;
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX, startY = e.clientY;
    const startSize = NM.sizeOf(ntLayout(), id);
    let curSize = startSize, moved = false, raf = 0;
    const move = (ev) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      const next = NM.clampSize(startSize + (Math.abs(dx) >= Math.abs(dy) ? dx : dy));
      if (next === curSize) return;
      curSize = next; moved = true;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; ntSetSize(id, curSize, false); });
    };
    const up = () => {
      window.removeEventListener('mousemove', move, true);
      window.removeEventListener('mouseup', up, true);
      if (raf) cancelAnimationFrame(raf);
      S.ntResizing = null;
      if (moved) ntSetSize(id, curSize, true);
      else { S.ntSel = id; renderNav(); renderNtEditBar(); }
    };
    S.ntResizing = { id };
    window.addEventListener('mousemove', move, true);
    window.addEventListener('mouseup', up, true);
  }
  function ntDropTarget(e) {
    const nav = $('ntNav'); const dragId = S.ntDragId; if (!nav || !dragId) return null;
    const itemEl = e.target && e.target.closest ? e.target.closest('#ntNav [data-nt-id]') : null;
    let zone = '';
    if (itemEl && itemEl.closest('.nte-item')) zone = NM.zoneOf(itemEl.getAttribute('data-nt-id'));
    const mainBox = nav.querySelector('.nt-nav-items'), footBox = nav.querySelector('.nt-nav-foot');
    if (!zone && mainBox && footBox) {
      const a = mainBox.getBoundingClientRect(), b = footBox.getBoundingClientRect();
      zone = e.clientY >= (a.bottom + b.top) / 2 ? 'foot' : 'main';
    }
    if (zone !== 'main' && zone !== 'foot') zone = 'main';
    const container = zone === 'foot' ? footBox : mainBox;
    if (!container) return null;
    const list = Array.from(container.querySelectorAll('[data-nt-id]')).filter((el) => el.getAttribute('data-nt-id') !== dragId);
    let index = list.length; let beforeEl = null;
    for (let i = 0; i < list.length; i++) {
      const r = list[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { index = i; beforeEl = list[i]; break; }
    }
    return { zone, index, beforeEl, list };
  }
  function clearNtDrop() {
    const nav = $('ntNav'); if (!nav) return;
    nav.querySelectorAll('.nte-drop-before,.nte-drop-after,.nte-dragging').forEach((x) => x.classList.remove('nte-drop-before', 'nte-drop-after', 'nte-dragging'));
  }
  function ntMoveTo(dragId, zone, index) {
    const lay = ntLayout();
    const main = lay.main.filter((x) => x !== dragId), foot = lay.foot.filter((x) => x !== dragId);
    const target = zone === 'foot' ? foot : main;
    target.splice(Math.max(0, Math.min(target.length, index)), 0, dragId);
    setLocalNtLayout({ main, foot, sizes: lay.sizes, size: lay.size });
    S.ntSel = dragId;
    renderNav(); renderNtEditBar();
    ntCommit({ main, foot });
  }
  function ntEditAction(act, el) {
    if (act === 'done') { setNtEdit(false); return; }
    if (act === 'reset') { ntReset(); return; }
    if (act === 'add') { ntAddItem(el.getAttribute('data-nt-id')); return; }
    if (act === 'hide') { const host = el.closest('[data-nt-id]'); if (host) ntHideItem(host.getAttribute('data-nt-id')); return; }
    if (act === 'resize') return;
    if (act === 'free-dec' || act === 'free-inc') {
      if (!S.freeSel) return;
      ntScaleFree(S.freeSel, ntFreeEntry(S.freeSel).s + (act === 'free-inc' ? 0.05 : -0.05)); return;
    }
    if (act === 'free-reset') { if (S.freeSel) ntResetFreeObject(S.freeSel); return; }
    if (act === 'size-dec' || act === 'size-inc') {
      if (!S.ntSel) return;
      ntSetSize(S.ntSel, NM.sizeOf(ntLayout(), S.ntSel) + (act === 'size-inc' ? 1 : -1), true); return;
    }
    if (act === 'hide-sel') { if (S.ntSel) ntHideItem(S.ntSel); return; }
    if (act === 'block') { const key = el.getAttribute('data-block'); if (key) toggleNtBlock(key); return; }
    if (act === 'tile-shape') { saveAppearance({ tileShape: NM.nextShape(appearance().tileShape, 1) }); return; }
    if (act === 'tile-size-dec' || act === 'tile-size-inc') {
      const ap = appearance();
      saveAppearance({ tileSize: NM.clampTileScale(ap.tileSize + (act === 'tile-size-inc' ? 5 : -5)) }); return;
    }
    if (act === 'panel-shape') { saveAppearance({ panelShape: NM.nextShape(appearance().panelShape, 1) }); return; }
    if (act === 'panel-size-dec' || act === 'panel-size-inc') {
      const ap = appearance();
      saveAppearance({ panelSize: NM.clampPanelScale(ap.panelSize + (act === 'panel-size-inc' ? 5 : -5)) }); return;
    }
    if (act === 'obj-shape') {
      const key = S.freeSel; if (!key) return;
      const ap = appearance();
      if (key.indexOf('tile:') === 0) {
        const idx = tileIndexByKey(key); const arr = tileList(); const cur = arr[idx]; if (!cur) return;
        const eff = effectiveTileShape(cur, ap);
        const next = NM.nextShape(eff, 1);
        cur.shape = next === ap.tileShape ? '' : next;
        saveTiles(arr).then(() => { S.freeHudSel = ''; syncFreeLayer(true); });
      } else if (PANEL_KEYS.indexOf(key) >= 0) {
        saveAppearance({ panelShape: NM.nextShape(ap.panelShape, 1) });
      }
      return;
    }
    if (act === 'obj-size') {
      const key = S.freeSel; if (!key || key.indexOf('tile:') !== 0) return;
      const idx = tileIndexByKey(key); const arr = tileList(); const cur = arr[idx]; if (!cur) return;
      cur.size = NM.nextTileSize(cur.size, 1);
      saveTiles(arr).then(() => { S.freeHudSel = ''; syncFreeLayer(true); });
      return;
    }
    if (act === 'obj-del') { deleteFreeObject(S.freeSel); return; }
  }
  function bindNtDnD() {
    const nav = $('ntNav'); if (!nav || nav.dataset.ntBound === '1') return;
    nav.dataset.ntBound = '1';
    nav.addEventListener('dragstart', (e) => {
      if (!S.ntEdit || S.ntResizing) { e.preventDefault(); return; }
      const el = e.target && e.target.closest ? e.target.closest('#ntNav [data-nt-id].nte-item') : null;
      if (!el) return;
      const id = el.getAttribute('data-nt-id');
      S.ntDragId = id; S.ntSel = id;
      try { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; } catch (_) {}
      el.classList.add('nte-dragging');
      renderNtEditBar();
    });
    nav.addEventListener('dragover', (e) => {
      if (!S.ntEdit || !S.ntDragId) return;
      const tgt = ntDropTarget(e); if (!tgt) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      nav.querySelectorAll('.nte-drop-before,.nte-drop-after').forEach((x) => x.classList.remove('nte-drop-before', 'nte-drop-after'));
      const markEl = tgt.beforeEl || tgt.list[tgt.list.length - 1] || null;
      if (markEl) markEl.classList.add(tgt.beforeEl ? 'nte-drop-before' : 'nte-drop-after');
    });
    nav.addEventListener('drop', (e) => {
      if (!S.ntEdit || !S.ntDragId) return;
      e.preventDefault();
      const dragId = S.ntDragId; const tgt = ntDropTarget(e);
      S.ntDragId = null; clearNtDrop();
      if (!tgt) { renderNav(); return; }
      ntMoveTo(dragId, tgt.zone, tgt.index);
    });
    nav.addEventListener('dragend', () => {
      if (!S.ntEdit) return;
      S.ntDragId = null; clearNtDrop(); renderNav(); renderNtEditBar();
    });
    nav.addEventListener('mousedown', (e) => {
      const grip = e.target && e.target.closest ? e.target.closest('[data-nte="resize"]') : null;
      if (!grip || !S.ntEdit) return;
      const host = grip.closest('[data-nt-id]'); if (!host) return;
      ntStartResize(e, host.getAttribute('data-nt-id'));
    });
  }
  function closeMenu() { if (!S.menuOpen) return; S.menuOpen = false; renderMoreMenu(); }
  function renderMoreMenu() {
    const menu = $('ntMoreMenu'); if (!menu) return;
    menu.hidden = !S.menuOpen;
    const more = $('ntNavMore');
    if (more) { more.classList.toggle('active', S.menuOpen); more.setAttribute('aria-expanded', S.menuOpen ? 'true' : 'false'); }
    clear(menu);
    if (!S.menuOpen) return;
    const item = (ic, label, fn) => h('button', { class: 'nt-menu-item', type: 'button', role: 'menuitem', onClick: fn }, icon(ic, 15), h('span', { text: label }));
    menu.appendChild(h('button', { class: 'nt-menu-item', type: 'button', role: 'menuitem', 'data-nt-menu': 'edit', onClick: () => { closeMenu(); setNtEdit(true); } },
      icon('layout', 15), h('span', { text: t('newtab.edit') })));
    menu.appendChild(item('layers', t('workspaces.new'), () => { closeMenu(); newWorkspace(); }));
    menu.appendChild(item('incognito', t('menu.newPrivate'), () => { closeMenu(); PG.action('newPrivate'); }));
    menu.appendChild(item('keyboard', t('menu.hotkeys'), () => { closeMenu(); PG.go('pelix://settings/#hotkeys'); }));
    menu.appendChild(item('info', t('menu.about'), () => { closeMenu(); PG.go('pelix://settings/#about'); }));
  }
  async function newWorkspace() {
    const res = await promptForm({ title: t('workspaces.new'), submitLabel: t('workspaces.new'), fields: [{ name: 'name', label: t('workspaces.nameLabel'), placeholder: t('workspaces.namePlaceholder'), maxLength: 40, value: t('workspaces.defaultName') }] });
    if (!res) return;
    const name = String(res.name || '').trim();
    if (!name) return;
    const r = await call('workspaces.new', { name });
    if (!r || !r.ok) toastFail(r);
  }

  // ── Top bar: workspaces, profile, private badge ───────────────
  function renderTop() {
    const st = S.state; if (!st) return;
    const top = clear($('ntTop'));
    const wsWrap = h('div', { class: 'nt-ws' });
    if (!st.settings.startPage || st.settings.startPage.showWorkspaces !== false) {
      const ws = st.workspaces || { list: [], activeId: '' };
      for (const w of ws.list || []) {
        const active = w.id === ws.activeId;
        wsWrap.appendChild(h('button', {
          class: `nt-ws-chip${active ? ' active' : ''}`, type: 'button', title: t('workspaces.switch'),
          onClick: () => { if (w.id !== ws.activeId) call('workspaces.switch', { id: w.id }); }
        }, h('i', { style: { background: w.color || 'var(--accent)' } }), h('span', { text: w.name })));
      }
      wsWrap.appendChild(h('button', { class: 'nt-ws-chip nt-ws-add', type: 'button', title: t('workspaces.new'), onClick: newWorkspace },
        icon('plus', 12), h('span', { text: t('workspaces.new') })));
    }
    top.appendChild(wsWrap);
    top.appendChild(h('span', { class: 'spacer' }));
    if (st.profile && st.profile.name) {
      top.appendChild(h('span', { class: 'nt-prof', title: st.profile.name },
        h('i', { style: { background: st.profile.color || 'var(--accent)' } }), h('span', { text: st.profile.name })));
    }
    if (st.app && st.app.isPrivate) top.appendChild(h('span', { class: 'nt-priv' }, icon('incognito', 13), h('span', { text: t('window.privateBadge') })));
  }

  // ── Clock + date + weather panel ──────────────────────────────
  function tickClock() {
    const st = S.state; if (!st) return;
    const sp = st.settings.startPage || {};
    const clock = $('ntClock'), date = $('ntDate'), week = $('ntWeekday'), greet = $('ntGreet');
    const now = new Date();
    const locale = PG.lang === 'en' ? 'en-GB' : 'ru-RU';
    if (clock) {
      clock.hidden = sp.showClock === false;
      if (sp.showClock !== false) {
        const txt = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        if (clock.textContent !== txt) {
          const had = clock.dataset.init === '1';
          clock.textContent = txt;
          clock.dataset.init = '1';
          if (had && motionAllowed()) {
            clock.classList.remove('tick');
            void clock.offsetWidth;
            clock.classList.add('tick');
          }
        }
      }
    }
    if (greet) {
      greet.hidden = sp.showClock === false;
      if (sp.showClock !== false) {
        const hr = now.getHours();
        const key = hr >= 5 && hr < 12 ? 'newtab.greetMorning' : hr >= 12 && hr < 18 ? 'newtab.greetDay' : hr >= 18 && hr < 23 ? 'newtab.greetEvening' : 'newtab.greetNight';
        greet.textContent = t(key);
      }
    }
    if (date) {
      const show = sp.showDate !== false;
      date.hidden = !show;
      if (week) week.hidden = !show;
      if (show) {
        try {
          const d = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(now).replace(/\s*г\.\s*$/, '');
          date.textContent = d.charAt(0).toUpperCase() + d.slice(1);
          const wd = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(now);
          if (week) week.textContent = wd.charAt(0).toUpperCase() + wd.slice(1);
        } catch (_) {
          date.textContent = now.toLocaleDateString();
          if (week) week.textContent = '';
        }
      }
    }
  }
  function renderHero() {
    const host = clear($('ntHero')); if (!host) return;
    const st = S.state || {};
    const sp = (st.settings && st.settings.startPage) || {};
    const mods = (st.settings && st.settings.modules) || {};
    const ap = appearance();
    host.className = `nt-head nt-cut ${shapeClass(ap.panelShape)}`;
    host.dataset.shape = ap.panelShape;
    setVar(host, '--panel-scale', String(ap.panelSize / 100));
    const clockOn = sp.showClock !== false, dateOn = sp.showDate !== false;
    const weatherOn = sp.showWeather !== false && !!mods.weather;
    host.hidden = !(clockOn || dateOn || weatherOn);
    const left = h('div', { class: 'nt-hero-left' });
    if (clockOn || dateOn) {
      left.appendChild(h('div', { class: 'nt-clock', id: 'ntClock', hidden: !clockOn, text: '00:00' }));
      const meta = h('div', { class: 'nt-hero-meta' },
        h('div', { class: 'nt-greet', id: 'ntGreet', hidden: !clockOn }),
        h('div', { class: 'nt-date', id: 'ntDate', hidden: !dateOn }),
        h('div', { class: 'nt-weekday', id: 'ntWeekday', hidden: !dateOn })
      );
      left.appendChild(meta);
    }
    host.appendChild(left);
    host.appendChild(h('button', {
      class: 'nt-weather', id: 'ntWeather', type: 'button', hidden: true,
      onClick: () => PG.go('pelix://settings/#start')
    }));
    tickClock();
    renderWeather();
  }
  function weatherInfo(code) {
    const c = Number(code);
    if (c === 0) return { icon: 'sun', key: 'newtab.wxClear' };
    if (c === 1 || c === 2) return { icon: 'cloudSun', key: 'newtab.wxPartly' };
    if (c === 3) return { icon: 'cloud', key: 'newtab.wxCloudy' };
    if (c === 45 || c === 48) return { icon: 'fog', key: 'newtab.wxFog' };
    if (c >= 51 && c <= 57) return { icon: 'rain', key: 'newtab.wxDrizzle' };
    if (c >= 80 && c <= 82) return { icon: 'rain', key: 'newtab.wxShowers' };
    if (c >= 61 && c <= 67) return { icon: 'rain', key: 'newtab.wxRain' };
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { icon: 'snow', key: 'newtab.wxSnow' };
    if (c >= 95) return { icon: 'thunder', key: 'newtab.wxThunder' };
    return { icon: 'cloud', key: 'newtab.wxCloudy' };
  }
  function weatherEnabled() {
    const s = settings();
    return !!(s.modules && s.modules.weather && s.startPage && s.startPage.showWeather);
  }
  async function loadWeather(force) {
    if (!weatherEnabled()) { S.weather = null; renderWeather(); return; }
    if (S.weatherLoading) return;
    S.weatherLoading = true;
    try {
      const r = await call('weather.get', { force: !!force });
      S.weather = r && r.ok ? r : null;
    } catch (_) { S.weather = null; }
    S.weatherLoading = false;
    renderWeather();
  }
  function renderWeather() {
    const el = $('ntWeather'); if (!el) return;
    if (!weatherEnabled() || !S.weather) { el.hidden = true; clear(el); return; }
    const w = S.weather;
    const sp = settings().startPage || {};
    const city = sp.weatherCity || '';
    const unit = w.unit === 'fahrenheit' ? '°F' : '°C';
    const info = weatherInfo(w.code);
    const cond = t(info.key);
    const feels = w.feels !== undefined ? t('newtab.feelsLike', { temp: `${Math.round(Number(w.feels))}${unit}` }) : '';
    el.hidden = false;
    el.title = feels ? `${t('newtab.weatherHint')} · ${feels}` : t('newtab.weatherHint');
    clear(el);
    el.appendChild(icon(info.icon, 34));
    el.appendChild(h('span', { class: 'wt', text: `${Math.round(Number(w.temp))}${unit}` }));
    el.appendChild(h('span', { class: 'wcol' },
      h('span', { class: 'wx', text: cond }),
      city ? h('span', { class: 'wc', text: city }) : null
    ));
  }

  // ── Brand hero: the living PELIX eye (official logo + rings, iris, glint, cursor gaze) + vector wordmark ──
  function renderBanner() {
    const st = S.state; const host = clear($('ntBanner')); if (!st || !host) return;
    const sp = (st.settings && st.settings.startPage) || {};
    host.hidden = sp.showBanner === false;
    const deco = { 'aria-hidden': 'true' };
    const eye = h('div', { class: 'nt-eye', id: 'ntEye', role: 'img', 'aria-label': t('newtab.eyeAria') },
      h('span', { class: 'nt-eye-halo', ...deco }),
      h('span', { class: 'nt-eye-rays', ...deco }),
      h('span', { class: 'nt-eye-ring r1', ...deco }),
      h('span', { class: 'nt-eye-ring r2', ...deco }),
      h('span', { class: 'nt-eye-orbit o1', ...deco }, h('i')),
      h('span', { class: 'nt-eye-orbit o2', ...deco }, h('i')),
      h('span', { class: 'nt-eye-tilt', ...deco },
        h('span', { class: 'nt-eye-blink' },
          h('img', { class: 'nt-banner-logo nt-eye-face', src: 'pelix://assets/brand/pelix-logo.png', alt: '', draggable: 'false' }),
          h('span', { class: 'nt-eye-iris' }),
          h('span', { class: 'nt-eye-glint' })
        )
      )
    );
    host.appendChild(h('div', { class: 'nt-banner-art' },
      h('span', { class: 'nt-banner-halo', ...deco }),
      eye
    ));
    host.appendChild(h('div', { class: 'nt-banner-txt' },
      h('h1', { class: 'nt-banner-title', text: 'PELIX' }),
      h('div', { class: 'nt-wordmark', id: 'ntWordmark', html: window.PGBrand ? window.PGBrand.markup({ delay: 80 }) : '' })
    ));
    if (st.app && st.app.version) host.appendChild(h('span', { class: 'nt-banner-ver', text: `v${st.app.version}` }));
    bindEyeTracking();
  }

  // ── Search & engines ──────────────────────────────────────────
  function renderEngines() {
    const st = S.state; if (!st) return;
    const engines = st.engines || [];
    const btnEl = $('ntEngSel'), menu = $('ntEngMenu');
    if (!btnEl || !menu) return;
    if (!S.engineTouched || !engines.some((e) => e.id === S.engine)) {
      const wanted = (st.settings.search && st.settings.search.engine) || 'google';
      S.engine = engines.some((e) => e.id === wanted) ? wanted : (engines[0] ? engines[0].id : '');
    }
    const cur = engines.find((e) => e.id === S.engine) || engines[0] || null;
    clear(btnEl);
    btnEl.appendChild(h('span', { class: 'nt-engsel-ic' }, icon('search', 17)));
    btnEl.appendChild(h('span', { class: 'nt-engsel-name', text: cur ? cur.name : t('newtab.noEngine') }));
    btnEl.appendChild(icon('chevronDown', 12));
    btnEl.disabled = !engines.length;
    btnEl.title = cur ? t('newtab.engineHint', { name: cur.name }) : t('newtab.noEngine');
    btnEl.setAttribute('aria-label', btnEl.title);
    btnEl.setAttribute('aria-expanded', S.engineMenuOpen ? 'true' : 'false');
    const q = $('ntQuery');
    if (q) q.placeholder = cur ? t('newtab.searchIn', { name: cur.name }) : t('newtab.searchPlaceholder');
    menu.hidden = !S.engineMenuOpen || !engines.length;
    clear(menu);
    if (menu.hidden) return;
    for (const e of engines) {
      const active = e.id === S.engine;
      menu.appendChild(h('button', {
        class: `nt-engopt${active ? ' active' : ''}`, type: 'button', role: 'option', 'aria-selected': active ? 'true' : 'false',
        onClick: () => { S.engine = e.id; S.engineTouched = true; S.engineMenuOpen = false; renderEngines(); focusSearch(); }
      }, h('span', { text: e.name }), active ? icon('check', 13) : null));
    }
  }
  async function submitSearch(e) {
    if (e) e.preventDefault();
    const input = $('ntQuery');
    const q = String(input.value || '').trim();
    if (!q) { input.focus(); return; }
    const engines = (S.state && S.state.engines) || [];
    const eng = engines.find((x) => x.id === S.engine) || engines[0];
    if (!eng || !eng.template) { toast(t('newtab.noEngine'), 'error'); return; }
    const url = String(eng.template).replace('%s', encodeURIComponent(q));
    const r = await PG.go(url);
    if (!r || !r.ok) toastFail(r);
  }

  // ── Tiles ─────────────────────────────────────────────────────
  function normalizeTileUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (/^pelix:\/\/[a-z-]+\/?(?:[?#].*)?$/i.test(s)) {
      try { return new URL(s).toString(); } catch (_) { return ''; }
    }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      if (!u.hostname || !u.hostname.includes('.')) return '';
      return u.toString();
    } catch (_) { return ''; }
  }
  function tileList() {
    const st = S.state;
    const list = st && st.settings.startPage && st.settings.startPage.tiles;
    return Array.isArray(list)
      ? list.filter((x) => x && typeof x === 'object' && x.url).map((x, i) => ({
        id: x.id || `tile-legacy-${i}`, title: String(x.title || ''), url: String(x.url), icon: x.icon || '',
        size: x.size === 'l' || x.size === 's' ? x.size : 'm',
        shape: NM.SHAPES.indexOf(x.shape) >= 0 ? x.shape : ''
      }))
      : [];
  }
  async function saveTiles(tiles) {
    const r = await PG.setting('startPage.tiles', tiles);
    if (!r || !r.ok) toastFail(r);
  }
  function brandKeyFor(url) {
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; }
    for (const [re, key] of BRAND_HOSTS) if (re.test(host)) return key;
    return '';
  }
  function tileIconNode(tile) {
    const key = brandKeyFor(tile.url);
    if (key && BRAND_SVG[key]) return h('span', { class: `nt-tile-ic nt-ti-${key}`, html: BRAND_SVG[key] });
    const letter = (tile.title || '?').trim().charAt(0).toUpperCase() || '?';
    return h('span', { class: 'nt-tile-ic nt-ti-letter', text: letter });
  }
  function renderTiles() {
    const st = S.state; if (!st) return;
    const host = clear($('ntTiles'));
    const sp = st.settings.startPage || {};
    const ap = appearance();
    const cols = Math.max(3, Math.min(8, Number(sp.columns) || 6));
    setVar(host, '--cols', String(cols));
    setVar(host, '--ts', String(ap.tileSize / 100));
    host.dataset.shape = ap.tileShape;
    host.dataset.size = String(ap.tileSize);
    const tiles = tileList();
    tiles.forEach((tile, idx) => {
      const shape = effectiveTileShape(tile, ap);
      const size = NM.TILE_SIZES.indexOf(tile.size) >= 0 ? tile.size : 'm';
      const el = h('div', {
        class: `nt-tile nt-cut ${shapeClass(shape)} size-${size}`, draggable: 'true', title: `${tile.title}\n${tile.url}`,
        dataset: { tileId: tile.id, shape, size }, role: 'link', tabindex: '0',
        onClick: () => { PG.go(tile.url); },
        onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); PG.go(tile.url); } }
      },
        tileIconNode(tile),
        h('span', { class: 'nt-tile-t', text: tile.title || tile.url }),
        h('span', { class: 'nt-tile-ops' },
          h('button', { class: 'nt-tile-op', type: 'button', title: t('newtab.tileEdit'), 'data-op': 'edit', onClick: (e) => { e.preventDefault(); e.stopPropagation(); editTile(idx); } }, icon('edit', 12)),
          h('button', { class: 'nt-tile-op', type: 'button', title: `${t('newtab.tileResize')} · ${tileSizeName(size)}`, 'data-op': 'resize', onClick: (e) => { e.preventDefault(); e.stopPropagation(); resizeTile(idx); } }, icon('maximize', 12)),
          h('button', { class: 'nt-tile-op', type: 'button', title: `${t('newtab.tileShape')} · ${shapeName(shape)}`, 'data-op': 'shape', onClick: (e) => { e.preventDefault(); e.stopPropagation(); cycleTileShape(idx); } }, icon('diamond', 12)),
          h('button', { class: 'nt-tile-op del', type: 'button', title: t('newtab.tileRemove'), 'data-op': 'del', onClick: (e) => { e.preventDefault(); e.stopPropagation(); removeTile(idx); } }, icon('x', 12))
        )
      );
      setVar(el, '--i', String(idx));
      el.addEventListener('dragstart', (e) => { S.dragIdx = idx; el.classList.add('dragging'); try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(idx)); } catch (_) {} });
      el.addEventListener('dragend', () => { S.dragIdx = -1; document.querySelectorAll('.nt-tile.drag-over').forEach((n) => n.classList.remove('drag-over')); el.classList.remove('dragging'); });
      el.addEventListener('dragover', (e) => { e.preventDefault(); if (S.dragIdx >= 0 && S.dragIdx !== idx) el.classList.add('drag-over'); });
      el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
      el.addEventListener('drop', async (e) => {
        e.preventDefault(); el.classList.remove('drag-over');
        const from = S.dragIdx;
        if (from < 0 || from === idx) return;
        const arr = tileList();
        const [moved] = arr.splice(from, 1);
        arr.splice(idx, 0, moved);
        S.dragIdx = -1;
        await saveTiles(arr);
      });
      host.appendChild(el);
    });
    if (ap.showAddTile !== false) {
      const addBtn = h('button', { class: `nt-tile nt-tile-add nt-cut ${shapeClass(ap.tileShape)}`, type: 'button', title: t('newtab.tileAdd'), onClick: addTile },
        h('span', { class: 'nt-tile-ic' }, icon('plus', 20)),
        h('span', { class: 'nt-tile-t', text: t('newtab.tileAdd') })
      );
      setVar(addBtn, '--i', String(tiles.length));
      host.appendChild(addBtn);
    }
  }
  async function addTile() {
    const res = await promptForm({
      title: t('newtab.tileAdd'), submitLabel: t('newtab.tileSave'),
      fields: [
        { name: 'title', label: t('newtab.tileTitle'), placeholder: t('newtab.tileTitlePlaceholder'), maxLength: 60 },
        { name: 'url', label: t('newtab.tileUrl'), placeholder: 'https://example.com/' }
      ]
    });
    if (!res) return;
    const url = normalizeTileUrl(res.url);
    if (!url) { toast(t('newtab.tileInvalidUrl'), 'error'); return; }
    let title = String(res.title || '').trim();
    if (!title) { try { title = new URL(url).hostname.replace(/^www\./, ''); } catch (_) { title = url; } }
    const arr = tileList();
    if (arr.length >= 40) { toast(t('newtab.tileLimit'), 'error'); return; }
    arr.push({ id: PG.uid('tile'), title: title.slice(0, 60), url, icon: '', size: 'm', shape: '' });
    await saveTiles(arr);
  }
  async function editTile(idx) {
    const arr = tileList();
    const cur = arr[idx]; if (!cur) return;
    const res = await promptForm({
      title: t('newtab.tileEdit'), submitLabel: t('newtab.tileSave'),
      fields: [
        { name: 'title', label: t('newtab.tileTitle'), value: cur.title, maxLength: 60 },
        { name: 'url', label: t('newtab.tileUrl'), value: cur.url }
      ]
    });
    if (!res) return;
    const url = normalizeTileUrl(res.url);
    if (!url) { toast(t('newtab.tileInvalidUrl'), 'error'); return; }
    cur.title = String(res.title || '').trim().slice(0, 60) || cur.title;
    cur.url = url;
    await saveTiles(arr);
  }
  async function resizeTile(idx) {
    const arr = tileList();
    if (!arr[idx]) return;
    arr[idx].size = NM.nextTileSize(arr[idx].size, 1);
    await saveTiles(arr);
  }
  async function cycleTileShape(idx) {
    const arr = tileList();
    const cur = arr[idx]; if (!cur) return;
    const ap = appearance();
    const next = NM.nextShape(effectiveTileShape(cur, ap), 1);
    // Back to the global silhouette stores '' so the tile follows future global shape changes again.
    cur.shape = next === ap.tileShape ? '' : next;
    await saveTiles(arr);
  }
  async function removeTile(idx) {
    const arr = tileList();
    const cur = arr[idx]; if (!cur) return;
    const ok = await PG.confirmDialog({ title: t('newtab.tileRemove'), message: t('newtab.tileRemoveConfirm', { title: cur.title || cur.url }), confirmLabel: t('newtab.tileRemove'), danger: true });
    if (!ok) return;
    arr.splice(idx, 1);
    await saveTiles(arr);
  }

  // ── Music widget (wide bottom player) ─────────────────────────
  function svcName(id) { const key = `music.service.${id}`; const name = t(key); return name === key ? id : name; }
  let volTimer = 0;
  function paintVol(inp, v) {
    if (!inp) return;
    setVar(inp, '--v', `${clampPct(v)}%`);
    const ic = inp.parentElement && inp.parentElement.querySelector('.nt-mu-vol-ic');
    if (ic) { clear(ic); ic.appendChild(icon(Number(inp.value) > 0 ? 'volume' : 'volumeOff', 15)); }
  }
  function sendVolume(inp, immediate) {
    if (!inp) return;
    const v = Math.max(0, Math.min(1, Number(inp.value) / 100));
    S.volBusyUntil = Date.now() + 700;
    paintVol(inp, Number(inp.value));
    if (volTimer) { clearTimeout(volTimer); volTimer = 0; }
    const go = () => { volTimer = 0; musicCmd('volume', v); };
    if (immediate) go(); else volTimer = setTimeout(go, 110);
  }
  function bindVol(inp, vol) {
    if (!inp) return;
    paintVol(inp, vol);
    inp.addEventListener('input', () => sendVolume(inp, false));
    inp.addEventListener('change', () => sendVolume(inp, true));
  }
  function syncMusicVolume() {
    const inp = $('ntMuVol'); const st = S.state;
    if (!inp || !st || !st.music) return;
    // Never fight the user's hand while the slider is being dragged / while a throttled command is in flight.
    if (Date.now() < (S.volBusyUntil || 0)) return;
    const vol = st.music.volume === undefined ? 1 : Number(st.music.volume);
    inp.value = String(Math.round(clampPct(vol * 100)));
    paintVol(inp, Number(inp.value));
  }
  function strHash(s) { let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return `${s.length}:${x}`; }
  function musicCurPos(cur) {
    if (!cur) return 0;
    let pos = Math.max(0, Number(cur.position) || 0);
    if (cur.playing) pos += Math.max(0, Date.now() - (Number(cur.updatedAt) || Date.now())) / 1000;
    const dur = Number(cur.duration) || 0;
    return dur > 0 ? Math.max(0, Math.min(dur, pos)) : pos;
  }
  function updateMusicProgress() {
    const st = S.state; const cur = st && st.music && st.music.current;
    const bar = $('ntMuBar'); if (!bar) return;
    const posEl = $('ntMuPos'), durEl = $('ntMuDur'), prog = $('ntMuProg'), seek = $('ntMuSeek');
    const dur = Number(cur && cur.duration) || 0;
    if (!cur || !(dur > 0)) { if (prog) prog.hidden = true; return; }
    const pos = musicCurPos(cur);
    if (prog) prog.hidden = false;
    const pct = (pos / dur) * 100;
    bar.style.width = `${pct.toFixed(2)}%`;
    if (posEl) posEl.textContent = PG.formatDuration(pos * 1000);
    if (durEl) durEl.textContent = PG.formatDuration(dur * 1000);
    if (seek) {
      setVar(seek, '--p', `${pct.toFixed(2)}%`);
      seek.setAttribute('aria-valuemax', String(Math.round(dur)));
      seek.setAttribute('aria-valuenow', String(Math.round(pos)));
      seek.setAttribute('aria-valuetext', `${PG.formatDuration(pos * 1000)} / ${PG.formatDuration(dur * 1000)}`);
    }
  }
  function seekToRatio(ratio) {
    const cur = S.state && S.state.music && S.state.music.current;
    const dur = Number(cur && cur.duration) || 0;
    if (!(dur > 0)) return;
    const r = Math.max(0, Math.min(1, Number(ratio) || 0));
    musicCmd('seek', Math.round(dur * r * 10) / 10);
  }
  async function musicCmd(action, value) {
    const st = S.state;
    const cur = st && st.music && st.music.current;
    if (action === 'volume') {
      // Volume is stored by the backend even without an open service tab; never optimistic, never blocking.
      let rv = null;
      try { rv = await call('music', { action: 'volume', value: Math.max(0, Math.min(1, Number(value) || 0)) }); } catch (_) { rv = null; }
      if (!rv || !rv.ok) toast((rv && rv.error) || t('toast.actionFailed'), 'error');
      return !!(rv && rv.ok);
    }
    if (action === 'playpause') {
      if (S.muBusy) return false;
      S.muBusy = true;
      if (!cur) renderMusic(false); // shows the "starting…" state while the service tab is opening
    }
    const prevPlaying = cur ? !!cur.playing : false, prevPos = cur ? musicCurPos(cur) : 0;
    // Optimistic UI: react on the same frame as the click; the state broadcast + post-command probe confirm it.
    if (action === 'playpause' && cur) {
      cur.playing = !prevPlaying; cur.updatedAt = Date.now(); cur.position = prevPos;
      renderMusic(false);
    } else if (action === 'seek' && cur) {
      cur.position = Math.max(0, Number(value) || 0); cur.updatedAt = Date.now();
      updateMusicProgress();
    }
    let r = null;
    try {
      r = await call('music', action === 'seek' ? { action, value } : { action });
    } catch (_) { r = null; }
    if (action === 'playpause') S.muBusy = false;
    if (!r || !r.ok) {
      if (action === 'playpause' && cur) { cur.playing = prevPlaying; cur.position = prevPos; cur.updatedAt = Date.now(); }
      else if (action === 'seek' && cur) { cur.position = prevPos; cur.updatedAt = Date.now(); updateMusicProgress(); }
      if (action === 'playpause') renderMusic(false);
      toast((r && r.error) || t('toast.actionFailed'), 'error');
      return false;
    }
    if (action === 'playpause') renderMusic(false);
    return true;
  }
  function musicVolEl(vol) {
    return h('div', { class: 'nt-mu-vol' },
      h('span', { class: 'nt-mu-vol-ic' }, icon(vol > 0 ? 'volume' : 'volumeOff', 15)),
      h('input', { id: 'ntMuVol', type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(vol)), title: t('music.volume'), 'aria-label': t('music.volume') })
    );
  }
  function musicServices(m) {
    const svcs = Array.isArray(m.services) ? m.services : [];
    if (!svcs.length) return null;
    const list = h('div', { class: 'nt-mu-services' });
    for (const sv of svcs) {
      const nm = svcName(sv.id);
      list.appendChild(h('button', { class: 'nt-mu-svc', type: 'button', title: t('newtab.openService', { name: nm }), onClick: () => { PG.go(sv.url, true); } },
        h('i', { class: `nt-mu-svc-dot svc-${sv.id}` }), h('span', { text: nm })));
    }
    return list;
  }
  function renderMusic(force) {
    const host = $('ntWMusic'); if (!host) return;
    const st = S.state;
    const m = (st && st.music) || { enabled: false, current: null, last: null, volume: 1, services: [] };
    const cur = m.current || null;
    const last = !cur && m.last ? m.last : null;
    const sig = JSON.stringify([
      PG.lang, m.enabled !== false, (m.services || []).map((s) => s.id),
      cur ? [cur.tabId, cur.title, cur.artist, cur.album, cur.service, !!cur.playing, cur.canNext !== false, cur.canPrev !== false, strHash(cur.artwork || ''), Number(cur.duration) > 0] : null,
      last ? [last.service, last.title, last.artist, strHash(last.artwork || '')] : null,
      cur ? null : !!S.muBusy
    ]);
    if (!force && sig === S.muSig && host.firstChild) { updateMusicProgress(); syncMusicVolume(); return; }
    S.muSig = sig;
    clear(host);
    if (m.enabled === false) {
      host.appendChild(h('div', { class: 'nt-w-head' },
        h('span', { class: 'nt-w-title' }, icon('music', 16), h('span', { text: t('toolbar.music') }))
      ));
      host.appendChild(h('div', { class: 'nt-w-off' },
        h('div', { class: 'nt-w-off-txt', text: t('newtab.musicOff') }),
        btn(t('newtab.openSettings'), 'sm', () => PG.go('pelix://settings/#modules'), 'settings')
      ));
      applyFreeTransforms();
      return;
    }
    const vol = clampPct((m.volume === undefined ? 1 : Number(m.volume)) * 100);
    if (!cur) {
      const svcs = musicServices(m);
      if (last) {
        // The service tab was closed (or PELIX restarted): offer one click to reopen it and resume the track.
        const svc = last.service ? svcName(last.service) : '';
        const title = last.title || t('music.unknownTitle');
        const sub = last.artist || last.album || '';
        const busy = !!S.muBusy;
        const art = h('div', { class: 'nt-mu-art' },
          last.artwork && /^data:image\//i.test(last.artwork) ? h('img', { src: last.artwork, alt: '', draggable: 'false' }) : icon('music', 24));
        const resume = () => { musicCmd('playpause'); };
        host.appendChild(h('div', { class: `nt-mu-empty nt-mu-restore${busy ? ' busy' : ''}` },
          h('button', { class: 'nt-mu-meta nt-mu-last', type: 'button', title: t('music.resumeHint', { name: svc }), disabled: busy, onClick: resume },
            art,
            h('span', { class: 'nt-mu-empty-txt' },
              h('span', { class: 'nt-mu-empty-t' }, h('span', { class: 'nt-mu-kicker', text: svc ? `${t('toolbar.music')} · ${svc}` : t('toolbar.music') })),
              h('span', { class: 'nt-mu-title', text: title }),
              sub ? h('span', { class: 'nt-mu-artist', text: sub }) : null
            )
          ),
          h('button', { class: 'nt-mu-resume-btn', type: 'button', disabled: busy, title: t('music.resumeHint', { name: svc }), onClick: resume },
            busy ? h('i', { class: 'nt-mu-spin', 'aria-hidden': 'true' }) : icon('play', 15),
            h('span', { text: busy ? t('music.starting') : t('music.continue') })
          ),
          musicVolEl(vol),
          svcs
        ));
        bindVol($('ntMuVol'), vol);
        applyFreeTransforms();
        return;
      }
      const kids = [
        h('span', { class: 'nt-mu-art' }, icon('music', 24)),
        h('div', { class: 'nt-mu-empty-txt' },
          h('div', { class: 'nt-mu-empty-t' },
            h('span', { class: 'nt-mu-kicker', text: t('toolbar.music') }),
            h('span', { text: t('music.nothingPlaying') })
          ),
          h('div', { class: 'nt-mu-empty-h', text: t('music.nothingPlayingHint') })
        )
      ];
      if (svcs) kids.push(svcs);
      host.appendChild(h('div', { class: 'nt-mu-empty' }, kids));
      applyFreeTransforms();
      return;
    }
    const serv = cur.service ? svcName(cur.service) : '';
    const title = cur.title || t('music.unknownTitle');
    const sub = cur.artist || cur.album || '';
    const art = h('div', { class: 'nt-mu-art' },
      cur.artwork && /^data:image\//i.test(cur.artwork) ? h('img', { src: cur.artwork, alt: '', draggable: 'false' }) : icon('music', 26),
      h('span', { class: 'nt-mu-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'))
    );
    const meta = h('button', { class: 'nt-mu-meta', type: 'button', title: t('music.goToTab'), onClick: () => { PG.action('musicFocus'); } },
      h('span', { class: 'nt-mu-title', text: title }),
      sub ? h('span', { class: 'nt-mu-artist', text: sub }) : null,
      serv ? h('span', { class: 'nt-mu-service', text: serv }) : null
    );
    const hasDur = Number(cur.duration) > 0;
    const seek = h('div', {
      class: 'nt-prog-bar', id: 'ntMuSeek', role: 'slider', tabindex: '0',
      title: t('music.seek'), 'aria-label': t('music.seek'), 'aria-valuemin': '0', 'aria-valuemax': String(Math.round(Number(cur.duration) || 0)), 'aria-valuenow': '0',
      onClick: (e) => { const b = seek.getBoundingClientRect(); if (b.width > 0) seekToRatio((e.clientX - b.left) / b.width); },
      onKeydown: (e) => {
        const dur = Number(cur.duration) || 0; if (!(dur > 0)) return;
        let target = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') target = musicCurPos(cur) + 5;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') target = musicCurPos(cur) - 5;
        else if (e.key === 'Home') target = 0;
        else if (e.key === 'End') target = dur - 0.2;
        if (target === null) return;
        e.preventDefault();
        musicCmd('seek', Math.max(0, Math.min(dur, target)));
      }
    }, h('i', { id: 'ntMuBar', style: { width: '0%' } }));
    const prog = h('div', { class: 'nt-prog', id: 'ntMuProg', hidden: !hasDur },
      h('span', { id: 'ntMuPos', text: '0:00' }),
      seek,
      h('span', { id: 'ntMuDur', text: hasDur ? PG.formatDuration(cur.duration * 1000) : '' })
    );
    const playLabel = cur.playing ? t('music.pause') : t('music.play');
    const ctrls = h('div', { class: 'nt-mu-ctrls' },
      h('button', { class: 'nt-mu-btn', id: 'ntMuPrev', type: 'button', title: t('music.prev'), 'aria-label': t('music.prev'), disabled: cur.canPrev === false, onClick: () => musicCmd('prev') }, icon('prev', 15)),
      h('button', { class: 'nt-mu-btn play', id: 'ntMuPlay', type: 'button', title: playLabel, 'aria-label': playLabel, 'aria-pressed': cur.playing ? 'true' : 'false', onClick: () => musicCmd('playpause') }, icon(cur.playing ? 'pause' : 'play', 17)),
      h('button', { class: 'nt-mu-btn', id: 'ntMuNext', type: 'button', title: t('music.next'), 'aria-label': t('music.next'), disabled: cur.canNext === false, onClick: () => musicCmd('next') }, icon('next', 15))
    );
    host.appendChild(h('div', { class: `nt-mu-row${cur.playing ? ' playing' : ''}` }, art, meta, ctrls, prog, musicVolEl(vol)));
    bindVol($('ntMuVol'), vol);
    updateMusicProgress();
    applyFreeTransforms();
  }

  // ── Lifecycle ─────────────────────────────────────────────────
  function applyTexts() {
    const q = $('ntQuery');
    if (q) q.setAttribute('aria-label', t('newtab.searchPlaceholder'));
    const go = $('ntGo');
    if (go) { go.title = t('newtab.searchGo'); go.setAttribute('aria-label', t('newtab.searchGo')); }
    const mus = $('ntWMusic');
    if (mus) mus.setAttribute('aria-label', t('toolbar.music'));
    document.title = `${t('newtab.pageTitle')} — PELIX`;
  }
  // ── Selective state updates ───────────────────────────────────
  // State broadcasts arrive for many reasons (music poller, tab changes, settings). Rebuilding the whole
  // page on each one restarted CSS animations, dropped hover state and closed nothing — so each section
  // is rebuilt only when its own inputs changed; the music widget updates its clock/extrapolated bar in place.
  const SIGS = { nav: '', top: '', hero: '', banner: '', engines: '', tiles: '' };
  function sectionSigs(st) {
    const sp = (st.settings && st.settings.startPage) || {};
    const mods = (st.settings && st.settings.modules) || {};
    const nlay = NM.normalize((st.settings && st.settings.layout) || {});
    const ap = NM.sanitizeAppearance({ tileShape: sp.tileShape, tileSize: sp.tileSize, panelShape: sp.panelShape, panelSize: sp.panelSize, showAddTile: sp.showAddTile, showBanner: sp.showBanner, showSearch: sp.showSearch, showMusic: sp.showMusic, showTop: sp.showTop });
    return {
      nav: JSON.stringify([PG.lang, nlay.main, nlay.foot, nlay.sizes, nlay.size]),
      top: JSON.stringify([PG.lang, st.workspaces || null, st.profile || null, !!(st.app && st.app.isPrivate), sp.showWorkspaces !== false, ap.showTop]),
      hero: JSON.stringify([PG.lang, sp.showClock !== false, sp.showDate !== false, sp.showWeather !== false, !!mods.weather, ap.panelShape, ap.panelSize]),
      banner: JSON.stringify([PG.lang, (st.app && st.app.version) || '', ap.showBanner]),
      engines: JSON.stringify([PG.lang, st.engines || null]),
      tiles: JSON.stringify([PG.lang, sp.tiles || null, sp.columns || null, ap.tileShape, ap.tileSize, ap.showAddTile])
    };
  }
  function renderSection(key, st) {
    switch (key) {
      case 'nav': renderNav(); break;
      case 'top': renderTop(); break;
      case 'hero': renderHero(); break;
      case 'banner': renderBanner(); break;
      case 'engines': renderEngines(); break;
      case 'tiles': if (S.dragIdx < 0) renderTiles(); break;
      default: break;
    }
    applyFreeTransforms();
  }
  function resetSigs() { for (const k of Object.keys(SIGS)) SIGS[k] = ''; }
  function renderAll() {
    if (!S.state) return;
    applyTexts();
    applyBg();
    const sigs = sectionSigs(S.state);
    for (const k of Object.keys(sigs)) { SIGS[k] = sigs[k]; renderSection(k, S.state); }
    renderMusic(true);
    applyBlocks();
    applyFreeTransforms();
  }
  function onState(st) {
    const prev = S.state;
    S.state = st;
    if (st.game) S.game = st.game;
    if (window.PGSounds) window.PGSounds.configure(st.settings, st.game);
    if (!prev) {
      renderAll();
      if (weatherEnabled()) { if (!S.weather) loadWeather(false); } else { S.weather = null; renderWeather(); }
      return;
    }
    applyTexts();
    applyBg();
    const sigs = sectionSigs(st);
    for (const k of Object.keys(sigs)) {
      if (sigs[k] === SIGS[k]) continue;
      SIGS[k] = sigs[k];
      renderSection(k, st);
    }
    renderMusic(false);
    if (weatherEnabled()) { if (!S.weather) loadWeather(false); } else if (S.weather) { S.weather = null; renderWeather(); }
    applyBlocks();
    applyFreeTransforms();
  }
  function onLang() {
    S.engineMenuOpen = false; S.menuOpen = false;
    S.muSig = '';
    resetSigs();
    renderAll();
  }

  (async function main() {
    const st = await PG.init({ active: 'newtab', titleKey: 'newtab.pageTitle', header: false });
    if (!st) return;
    S.state = st;
    S.game = st.game || null;
    if (window.PGSounds) window.PGSounds.configure(st.settings, st.game);
    if (!PG.lang) PG.lang = 'ru';
    fillIcons(document);
    $('ntSearch').addEventListener('submit', submitSearch);
    $('ntEngSel').addEventListener('click', () => { S.engineMenuOpen = !S.engineMenuOpen; renderEngines(); });
    PG.onEvent((msg) => { if (msg && msg.type === 'newtab-edit') setNtEdit(msg.on !== false); });
    bindNtDnD();
    // Rail edit mode: × / resize grip / edit bar actions and item selection are resolved here before page handlers.
    document.addEventListener('click', (e) => {
      const tgt = e.target;
      if (!tgt || !tgt.closest) return;
      const nteEl = tgt.closest('[data-nte]');
      if (nteEl) { e.preventDefault(); e.stopPropagation(); ntEditAction(nteEl.getAttribute('data-nte'), nteEl); return; }
      if (S.ntEdit) {
        const host = tgt.closest('#ntNav [data-nt-id]');
        if (host) {
          e.preventDefault(); e.stopPropagation();
          const id = host.getAttribute('data-nt-id');
          S.ntSel = S.ntSel === id ? '' : id;
          renderNav(); renderNtEditBar(); return;
        }
        if (tgt.closest('#ntNav')) { e.preventDefault(); e.stopPropagation(); }
      }
    }, true);
    // Interface sounds on new-tab controls (buttons, tiles, music chips); links handled by the browser chrome keep quiet.
    document.addEventListener('click', (e) => {
      const snd = window.PGSounds; if (!snd || !e.target || !e.target.closest) return;
      const el = e.target.closest('button, [role="button"], .nt-tile, .nt-music-chip');
      if (!el || el.disabled) return;
      snd.play('click');
    });
    document.addEventListener('change', (e) => {
      const t = e.target; const snd = window.PGSounds;
      if (!snd || !t || t.tagName !== 'INPUT' || t.type !== 'checkbox') return;
      snd.play(t.checked ? 'toggleOn' : 'toggleOff');
    });
    document.addEventListener('mousedown', (e) => {
      const tgt = e.target;
      const inEl = (sel) => !!(tgt && tgt.closest && tgt.closest(sel));
      if (S.menuOpen && !inEl('#ntMoreMenu') && !inEl('#ntNavMore')) closeMenu();
      if (S.engineMenuOpen && !inEl('#ntEngMenu') && !inEl('#ntEngSel')) { S.engineMenuOpen = false; renderEngines(); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (S.ntEdit) { e.preventDefault(); setNtEdit(false); return; }
        if (S.menuOpen) closeMenu();
        if (S.engineMenuOpen) { S.engineMenuOpen = false; renderEngines(); }
        return;
      }
      if (e.key === '/' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const ae = document.activeElement;
        const tag = ae && ae.tagName ? ae.tagName.toLowerCase() : '';
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select' && !(ae && ae.isContentEditable)) { e.preventDefault(); focusSearch(); }
      }
    });
    document.addEventListener('visibilitychange', () => { if (S.state) applyBg(); });
    window.addEventListener('pagehide', () => { stopLive(); });
    window.addEventListener('beforeunload', () => { stopLive(); });
    window.addEventListener('resize', () => { if (S.live && S.live.pl) S.live.pl.resize(); });
    S.clockTimer = setInterval(() => { tickClock(); updateMusicProgress(); }, 1000);
    PG.onState = onState;
    PG.onLang = onLang;
    renderAll();
    const q = PG.parseQuery ? PG.parseQuery() : {};
    if (q.edit === '1') setNtEdit(true);
    loadWeather(false);
  })();
})();
