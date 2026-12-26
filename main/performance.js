'use strict';
// Adaptive Performance Engine. Uses only real Electron/Windows mechanisms:
// background throttling, sleeping tabs (destroying renderer views and restoring on demand), memory guard.
const { EventEmitter } = require('events');
const { log } = require('./logger');

const BUILTIN_IDS = ['max', 'balanced', 'normal'];
const PROFILE_IDS = ['max', 'balanced', 'normal', 'custom'];

function clampNumber(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

class PerformanceEngine extends EventEmitter {
  constructor(ctx, monitor) {
    super();
    this.ctx = ctx;
    this.monitor = monitor;
    this.timer = null;
    this.gamePrevProfile = null;
    this.gameModeActive = false;
    this.gameFreedKb = 0;
    this.lastGameFreedKb = 0;
    this.gameSlept = new Map(); // tabId → measured KiB freed during current Game Mode session
    this.lastTickAt = 0;
  }

  get profiles() { return this.ctx.settings.get('performance.profiles', {}); }
  get activeId() { return this.ctx.settings.get('performance.activeProfile', 'normal'); }
  activeProfile() {
    const p = this.profiles[this.activeId] || this.profiles.normal;
    return { id: this.activeId, ...p };
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { try { this.tick(); } catch (err) { log().warn('performance tick failed', err.message); } }, 15000);
    if (this.timer.unref) this.timer.unref();
    this.applyToAllTabs();
  }
  stop() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  state() {
    return {
      activeProfile: this.activeId, profiles: this.profiles, memoryGuard: !!this.ctx.settings.get('performance.memoryGuard', true),
      gameModeActive: this.gameModeActive, gamePrevProfile: this.gamePrevProfile,
      gameFreedKb: this.gameModeActive ? this.gameFreedKb : this.lastGameFreedKb,
      gameSleptTabs: this.gameSlept.size
    };
  }

  setProfile(id) {
    if (!PROFILE_IDS.includes(id)) return { ok: false, error: 'Неизвестный профиль' };
    // During Game Mode a manual switch changes the current profile only; gamePrevProfile is still restored on exit.
    this.ctx.settings.set('performance.activeProfile', id, { immediate: true });
    this.applyToAllTabs();
    this.emit('changed');
    return { ok: true, state: this.state() };
  }

  updateCustom(patch) {
    const cur = { ...(this.profiles.custom || {}) };
    const next = {
      ...cur,
      titleKey: cur.titleKey || 'perf.custom',
      sleepAfterMinutes: clampNumber(patch.sleepAfterMinutes !== undefined ? patch.sleepAfterMinutes : cur.sleepAfterMinutes, 0, 1440, 20),
      backgroundThrottling: patch.backgroundThrottling !== undefined ? !!patch.backgroundThrottling : cur.backgroundThrottling !== false,
      sleepOnMemoryPercent: clampNumber(patch.sleepOnMemoryPercent !== undefined ? patch.sleepOnMemoryPercent : cur.sleepOnMemoryPercent, 0, 99, 85),
      maxBackgroundTabs: clampNumber(patch.maxBackgroundTabs !== undefined ? patch.maxBackgroundTabs : cur.maxBackgroundTabs, 0, 100, 0),
      gameExtraSleep: patch.gameExtraSleep !== undefined ? !!patch.gameExtraSleep : !!cur.gameExtraSleep
    };
    this.ctx.settings.set('performance.profiles.custom', next, { immediate: true });
    if (this.activeId === 'custom') this.applyToAllTabs();
    this.emit('changed');
    return { ok: true, custom: next };
  }

  applyToAllTabs() {
    const profile = this.activeProfile();
    const wm = this.ctx.windowManager;
    if (!wm) return;
    for (const c of wm.controllersForContext(this.ctx)) {
      for (const tab of c.tabs.all()) {
        if (tab.wc && !tab.wc.isDestroyed()) {
          try { tab.wc.setBackgroundThrottling(profile.backgroundThrottling !== false); } catch (_) {}
        }
      }
    }
  }

  _controllers() {
    const wm = this.ctx.windowManager;
    return wm ? wm.controllersForContext(this.ctx) : [];
  }

  _sleepCandidates(controller, excludeActive = true) {
    const activeIds = new Set(controller.paneTabIds());
    return controller.tabs.all().filter((t) => !t.pinned && !t.audible && !t.asleep && !(excludeActive && activeIds.has(t.id)) && t.url && t.url.startsWith('http'));
  }

  tick() {
    this.lastTickAt = Date.now();
    const profile = this.activeProfile();
    // 1. Background throttling enforcement (covers tabs created before a profile switch).
    this.applyToAllTabs();

    for (const c of this._controllers()) {
      const candidates = this._sleepCandidates(c).sort((a, b) => (a.lastActiveAt || 0) - (b.lastActiveAt || 0));
      // 2. Time-based sleeping.
      if (profile.sleepAfterMinutes > 0) {
        const limit = Date.now() - profile.sleepAfterMinutes * 60000;
        for (const tab of candidates) {
          if ((tab.lastActiveAt || 0) < limit) c.tabs.sleep(tab.id, { reason: 'inactive' });
        }
      }
      // 3. Max background tabs.
      if (profile.maxBackgroundTabs > 0) {
        const remaining = this._sleepCandidates(c).sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0));
        for (const tab of remaining.slice(profile.maxBackgroundTabs)) c.tabs.sleep(tab.id, { reason: 'limit' });
      }
    }

    // 4. Memory guard using real system RAM pressure.
    if (this.ctx.settings.get('performance.memoryGuard', true) && profile.sleepOnMemoryPercent > 0) {
      const sample = this.monitor ? this.monitor.latest : null;
      if (sample && sample.ramPercent >= profile.sleepOnMemoryPercent) {
        for (const c of this._controllers()) {
          const candidates = this._sleepCandidates(c).sort((a, b) => (a.lastActiveAt || 0) - (b.lastActiveAt || 0));
          for (const tab of candidates.slice(0, 3)) c.tabs.sleep(tab.id, { reason: 'memory' });
        }
      }
    }
  }

  onTabSlept(tab, reason, freedKb) {
    if (this.gameModeActive && (reason === 'game' || reason === 'game-memory')) {
      tab.lastGameFreedKb = freedKb || 0;
      this.gameSlept.set(tab.id, tab.lastGameFreedKb);
      this.gameFreedKb += tab.lastGameFreedKb;
      this.emit('changed');
    }
  }

  onTabWoken(tab) {
    if (this.gameSlept.has(tab.id)) {
      this.gameFreedKb = Math.max(0, this.gameFreedKb - (this.gameSlept.get(tab.id) || 0));
      this.gameSlept.delete(tab.id);
      this.emit('changed');
    }
  }

  enterGame(profileId) {
    const target = PROFILE_IDS.includes(profileId) ? profileId : this.activeId;
    if (!this.gameModeActive) {
      this.gameModeActive = true;
      this.gamePrevProfile = this.activeId;
      this.gameFreedKb = 0;
      this.gameSlept.clear();
    }
    this._switchingForGame = true;
    this.ctx.settings.set('performance.activeProfile', target, { immediate: true });
    this._switchingForGame = false;
    this.applyToAllTabs();
    this.emit('changed');
    return { activeProfile: target, prevProfile: this.gamePrevProfile };
  }

  exitGame() {
    if (!this.gameModeActive) return;
    const prev = this.gamePrevProfile || 'normal';
    this.gameModeActive = false;
    this.gamePrevProfile = null;
    this.lastGameFreedKb = this.gameFreedKb;
    this._switchingForGame = true;
    this.ctx.settings.set('performance.activeProfile', PROFILE_IDS.includes(prev) ? prev : 'normal', { immediate: true });
    this._switchingForGame = false;
    this.applyToAllTabs();
    // Keep the measured value available to the UI until the next Game Mode session starts.
    this.emit('changed');
  }

  async sleepBackgroundForGame() {
    let freed = 0;
    for (const c of this._controllers()) {
      for (const tab of this._sleepCandidates(c)) {
        if (tab.audible) continue;
        const before = this.gameFreedKb;
        await c.tabs.sleep(tab.id, { reason: 'game' });
        freed += this.gameFreedKb - before;
      }
    }
    return freed;
  }
}

module.exports = { PerformanceEngine, PROFILE_IDS, BUILTIN_IDS, clampNumber };
