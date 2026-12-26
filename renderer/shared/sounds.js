/* PELIX — interface sounds. One shared player for every renderer surface (chrome, new tab, settings).
   Real WAV files from pelix://assets/sounds/; every failure (missing file, blocked autoplay) is silent. */
(function () {
  'use strict';

  const BASE = 'pelix://assets/sounds/';
  const EVENTS = {
    click: { file: 'click.wav', group: 'interface' },
    toggleOn: { file: 'toggle-on.wav', group: 'interface' },
    toggleOff: { file: 'toggle-off.wav', group: 'interface' },
    tab: { file: 'tab.wav', group: 'tabs' },
    notify: { file: 'notify.wav', group: 'notifications' },
    downloadDone: { file: 'download-done.wav', group: 'downloads' },
    error: { file: 'error.wav', group: 'errors' },
    gameOn: { file: 'game-on.wav', group: 'game' },
    gameOff: { file: 'game-off.wav', group: 'game' }
  };
  const GROUPS = ['interface', 'tabs', 'notifications', 'downloads', 'errors', 'game'];
  const GAME_EVENTS = { gameOn: true, gameOff: true };
  const DEFAULT_VOLUME = 0.6;

  const settings = {
    enabled: true,
    volume: DEFAULT_VOLUME,
    groups: { interface: true, tabs: true, notifications: true, downloads: true, errors: true, game: true },
    moduleOn: true,
    notificationSound: true,
    game: false
  };

  function clampVolume(v) {
    const n = typeof v === 'number' ? v : parseFloat(v);
    if (!Number.isFinite(n)) return DEFAULT_VOLUME;
    return Math.max(0, Math.min(1, n));
  }

  /** Apply the current browser settings + Game Mode flag. Accepts (settings, game) or ({ settings, game }). */
  function configure(a, b) {
    let s = a && typeof a === 'object' && a.settings !== undefined ? a.settings : a;
    const game = b !== undefined ? b : (a && typeof a === 'object' && a.settings !== undefined ? a.game : undefined);
    if (!s || typeof s !== 'object') s = {};
    const snd = (s.sounds && typeof s.sounds === 'object') ? s.sounds : {};
    const grp = (snd.groups && typeof snd.groups === 'object') ? snd.groups : {};
    settings.enabled = snd.enabled !== false;
    settings.volume = clampVolume(snd.volume === undefined ? DEFAULT_VOLUME : snd.volume);
    for (const g of GROUPS) settings.groups[g] = grp[g] !== false;
    settings.moduleOn = !(s.modules && s.modules.sounds === false);
    const priv = (s.privacy && typeof s.privacy === 'object') ? s.privacy : {};
    settings.notificationSound = priv.notificationSound !== false;
    settings.game = !!(game && (game.active === true || game === true));
    return snapshot();
  }

  function snapshot() {
    return {
      enabled: settings.enabled, volume: settings.volume, moduleOn: settings.moduleOn,
      notificationSound: settings.notificationSound, game: settings.game, groups: { ...settings.groups }
    };
  }

  /** True if the event may sound right now. opts.preview ignores the group switches and Game Mode. */
  function canPlay(event, opts) {
    const def = EVENTS[event];
    if (!def) return false;
    if (!settings.moduleOn) return false;
    if (opts && opts.preview) return true;
    if (!settings.enabled) return false;
    if (!settings.groups[def.group]) return false;
    if (event === 'notify' && !settings.notificationSound) return false;
    if (settings.game && !GAME_EVENTS[event]) return false;
    return true;
  }

  function urlFor(event) { const def = EVENTS[event]; return def ? BASE + def.file : ''; }

  function play(event, opts) {
    const o = opts || {};
    if (!canPlay(event, o)) return false;
    const volume = clampVolume(o.volume !== undefined ? o.volume : settings.volume) * (o.gain === undefined ? 0.9 : o.gain);
    if (volume <= 0) return false;
    try {
      const AudioCtor = (typeof window !== 'undefined' && window.Audio) || (typeof Audio !== 'undefined' ? Audio : null);
      if (!AudioCtor) return false;
      const audio = new AudioCtor(urlFor(event));
      audio.volume = Math.max(0, Math.min(1, volume));
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      return true;
    } catch (_) { return false; }
  }

  function preview(event) { return play(EVENTS[event] ? event : 'click', { preview: true }); }

  window.PGSounds = {
    EVENTS, GROUPS, GAME_EVENTS, BASE,
    configure, canPlay, play, preview, urlFor, snapshot,
    defaults: { enabled: true, volume: DEFAULT_VOLUME, groups: { interface: true, tabs: true, notifications: true, downloads: true, errors: true, game: true } }
  };
})();
