'use strict';
// Game Mode: Pelix.GameWatcher.exe detects fullscreen games (Win32 foreground window, no injection).
// Entering Game Mode switches the performance profile, optionally sleeps background tabs, minimizes or
// backgrounds the browser, pauses wallpaper animation and suspends site notifications. Exiting restores everything.
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { log } = require('./logger');
const { PROFILE_IDS } = require('./performance');

function normProc(name) {
  return String(name || '').trim().toLowerCase().replace(/\.exe$/i, '');
}

class GameModeService {
  constructor(appCtx) {
    this.app = appCtx;
    this.ctx = appCtx.ctx;
    this.proc = null;
    this._wantKey = 'off';
    this._runningKey = 'off';
    this._retryTimer = null;
    this._disposed = false;
    this.detectedGame = null;
    this.manual = false;
    this.active = false;
    this.manualProfile = '';
    this.minimizedIds = [];
    this.notificationsSuspended = false;
    this.wallpaperPaused = false;
    this.hudAuto = false;
    this.watcherError = '';
    this.trigger = '';
  }

  get settings() { return this.ctx.settings; }
  get enabled() { return !!this.settings.get('modules.gameMode', true); }
  get helperPath() { return path.join(this.app.appRoot, 'helpers', 'bin', 'Pelix.GameWatcher.exe'); }

  bindings() {
    const list = this.settings.get('performance.gameBindings', []);
    return Array.isArray(list) ? list.filter((b) => b && b.process).map((b) => ({ process: normProc(b.process), profile: PROFILE_IDS.includes(b.profile) ? b.profile : 'max' })) : [];
  }

  _watchlist() {
    const set = new Set();
    for (const b of this.bindings()) if (b.process) set.add(b.process);
    return [...set];
  }

  _desiredKey() {
    if (!this.enabled || !this.settings.get('gameMode.autoDetect', true)) return 'off';
    return `on:${this._watchlist().join(';')}`;
  }

  /** Called on startup and whenever game-mode related settings change. */
  configure() {
    if (this._disposed || !this.ctx) return;
    const key = this._desiredKey();
    this._wantKey = key;
    if (key === this._runningKey) return;
    this._stopWatcher();
    this._runningKey = key;
    if (key === 'off') {
      if (this.detectedGame) { this.detectedGame = null; this._recompute(); }
      else this._broadcast();
      return;
    }
    this._startWatcher(key);
  }

  _startWatcher(key) {
    if (this._disposed) return;
    if (!fs.existsSync(this.helperPath)) {
      this.watcherError = 'helper_missing';
      log().warn('GameWatcher helper not found', this.helperPath);
      this._broadcast();
      return;
    }
    const list = this._watchlist();
    const args = ['--stdin', '--interval', '1500'];
    if (list.length) args.push('--watchlist', list.join(';'));
    let proc;
    try {
      proc = spawn(this.helperPath, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      this.watcherError = err.message;
      log().warn('GameWatcher spawn failed', err.message);
      this._scheduleRetry(key);
      return;
    }
    this.proc = proc;
    this.watcherError = '';
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.game === true) this._onDetected({ process: msg.process || '', processKey: normProc(msg.processKey || msg.process), pid: msg.pid || 0, title: msg.title || '', path: msg.path || '', fullscreen: !!msg.fullscreen, timestamp: msg.timestamp || Date.now() });
          else if (msg.game === false) this._onDetected(null);
        } catch (_) { /* ignore malformed line */ }
      }
    });
    proc.stderr.on('data', (d) => { this.watcherError = String(d).slice(0, 300); });
    proc.on('error', (err) => { this.watcherError = err.message; log().warn('GameWatcher error', err.message); });
    proc.on('exit', (code) => {
      if (this.proc !== proc) return;
      this.proc = null;
      log().info('GameWatcher exited', code);
      if (!this._disposed && this._runningKey === key && this._wantKey === key) this._scheduleRetry(key);
    });
  }

  _scheduleRetry(key) {
    if (this._disposed || this._retryTimer) return;
    this._retryTimer = setTimeout(() => {
      this._retryTimer = null;
      if (this._disposed) return;
      if (this._runningKey === key && this._wantKey === key && !this.proc) this._startWatcher(key);
    }, 5000);
    if (this._retryTimer.unref) this._retryTimer.unref();
  }

  _stopWatcher() {
    if (this._retryTimer) { clearTimeout(this._retryTimer); this._retryTimer = null; }
    const proc = this.proc;
    this.proc = null;
    if (proc) {
      try { proc.stdin.end(); } catch (_) {}
      try { proc.kill(); } catch (_) {}
    }
  }

  _broadcast() {
    try { if (this.app.windows) this.app.windows.broadcastState(true); } catch (_) {}
  }

  _onDetected(game) {
    const prev = this.detectedGame;
    if (!game && !prev) return;
    if (game && prev && prev.processKey === game.processKey && prev.pid === game.pid && prev.title === game.title) return;
    this.detectedGame = game;
    this._recompute();
  }

  _profileForGame(game) {
    if (!game) return '';
    const bg = this.bindings().find((b) => b.process === game.processKey);
    const def = PROFILE_IDS.includes(this.settings.get('gameMode.defaultProfile', 'max')) ? this.settings.get('gameMode.defaultProfile', 'max') : 'max';
    if (bg && this.settings.get('gameMode.useProfileFromBinding', true)) return bg.profile;
    return def;
  }

  _recompute() {
    const should = this.manual || !!this.detectedGame;
    if (should === this.active) { this._broadcast(); return; }
    if (should) this._enter(); else this._exit();
}

  _enter() {
    const perf = this.app.perf;
    this.active = true;
    this.trigger = this.manual && !this.detectedGame ? 'manual' : (this.manual ? 'manual+auto' : 'auto');
    let target;
    if (this.detectedGame && !this.manual) target = this._profileForGame(this.detectedGame);
    else if (this.manual) target = this.manualProfile || (PROFILE_IDS.includes(this.settings.get('gameMode.defaultProfile', 'max')) ? this.settings.get('gameMode.defaultProfile', 'max') : 'max');
    else target = 'max';
    if (perf) perf.enterGame(target);
    this.notificationsSuspended = !!this.settings.get('gameMode.suspendNotifications', true);
    this.wallpaperPaused = !!this.settings.get('gameMode.pauseWallpaper', true);

    // Extra sleeping of background tabs (only when the profile wants it or gameMode.extraSleep is on).
    if (perf && this.settings.get('gameMode.extraSleep', true)) {
      perf.sleepBackgroundForGame().then(() => this._broadcast()).catch(() => {});
    }

    // Window behavior for automatically detected games.
    this.minimizedIds = [];
    const behavior = this.settings.get('gameMode.behavior', 'minimize');
    const wm = this.app.windows;
    if (this.detectedGame && wm) {
      for (const c of wm.controllers.values()) {
        if (c._closed || c.win.isDestroyed()) continue;
        try {
          if (behavior === 'minimize') {
            if (!c.win.isMinimized()) { this.minimizedIds.push(c.id); c.win.minimize(); }
          } else if (behavior === 'background') {
            c.win.blur();
          }
        } catch (_) {}
      }
    }

    // Game HUD inside browser windows (not over the game).
    this.hudAuto = false;
    if (this.settings.get('modules.monitor', true) && wm) {
      for (const c of wm.controllers.values()) {
        if (c._closed) continue;
        const had = c.overlay && c.overlay.kind === 'hud';
        if (!had) {
          try { c.toggleHud(true); this.hudAuto = true; } catch (_) {}
        }
      }
    }
    log().info('Game Mode entered', { trigger: this.trigger, profile: target, game: this.detectedGame ? this.detectedGame.process : '' });
    this._broadcast();
    try { if (wm) wm.broadcastSound('gameOn'); } catch (_) {}
  }

  _exit() {
    const perf = this.app.perf;
    const wm = this.app.windows;
    this.active = false;
    if (wm) {
      for (const id of this.minimizedIds) {
        const c = wm.controllers.get(id);
        if (c && !c._closed && !c.win.isDestroyed()) {
          try { if (c.win.isMinimized()) c.win.restore(); } catch (_) {}
        }
      }
      if (this.hudAuto) {
        for (const c of wm.controllers.values()) {
          if (c._closed) continue;
          if (c.overlay && c.overlay.kind === 'hud') { try { c.toggleHud(false); } catch (_) {} }
        }
      }
    }
    this.minimizedIds = [];
    this.hudAuto = false;
    this.notificationsSuspended = false;
    this.wallpaperPaused = false;
    if (perf) perf.exitGame();
    this.trigger = '';
    log().info('Game Mode exited');
    this._broadcast();
    try { if (wm) wm.broadcastSound('gameOff'); } catch (_) {}
  }

  /** Manual toggle from hotkey/toolbar/menu. */
  toggleManual() {
    if (!this.enabled) return { ok: false, error: this.ctx.t('game.disabled') };
    this.manual = !this.manual;
    if (!this.manual) this.manualProfile = '';
    this._recompute();
    return { ok: true, active: this.active };
  }

  setManual(active) {
    if (!this.enabled) return { ok: false, error: this.ctx.t('game.disabled') };
    this.manual = !!active;
    if (!this.manual) this.manualProfile = '';
    this._recompute();
    return { ok: true, active: this.active };
  }

  setManualProfile(profileId) {
    if (!PROFILE_IDS.includes(profileId)) return { ok: false, error: 'Неизвестный профиль' };
    this.manualProfile = profileId;
    if (this.active && this.app.perf) {
      this.app.perf.enterGame(profileId);
      this._broadcast();
    }
    return { ok: true };
  }

  state() {
    const perf = this.app.perf;
    const current = perf ? perf.activeProfile() : null;
    return {
      enabled: this.enabled,
      active: this.active,
      manual: this.manual,
      trigger: this.trigger,
      detected: this.detectedGame ? { ...this.detectedGame } : null,
      boundProfile: this.detectedGame ? this._profileForGame(this.detectedGame) : '',
      manualProfile: this.manualProfile,
      defaultProfile: this.settings.get('gameMode.defaultProfile', 'max'),
      behavior: this.settings.get('gameMode.behavior', 'minimize'),
      autoDetect: !!this.settings.get('gameMode.autoDetect', true),
      extraSleep: !!this.settings.get('gameMode.extraSleep', true),
      notificationsSuspended: this.notificationsSuspended,
      wallpaperPaused: this.wallpaperPaused,
      watcherRunning: !!this.proc,
      watcherError: this.watcherError,
      bindings: this.bindings(),
      currentProfile: current ? { id: current.id, titleKey: current.titleKey || `perf.${current.id}`, sleepAfterMinutes: current.sleepAfterMinutes, backgroundThrottling: current.backgroundThrottling !== false, sleepOnMemoryPercent: current.sleepOnMemoryPercent, maxBackgroundTabs: current.maxBackgroundTabs, gameExtraSleep: !!current.gameExtraSleep } : null,
      minimizedWindows: this.minimizedIds.length,
      hudAuto: this.hudAuto
    };
  }

  dispose() {
    this._disposed = true;
    this._stopWatcher();
    try { if (this.active) { this.active = false; if (this.app.perf) this.app.perf.exitGame(); } } catch (_) {}
  }
}

module.exports = { GameModeService, normProc };
