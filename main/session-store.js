'use strict';
// Session persistence with crash recovery and periodic/manual backups.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { atomicWriteJson, readJson, clone } = require('./store');
const { log } = require('./logger');

class SessionStore extends EventEmitter {
  constructor(ctx, { takeSnapshot, restoreSnapshot }) {
    super();
    this.ctx = ctx;
    this.file = path.join(ctx.dir, 'session.json');
    this.backupsDir = path.join(ctx.dir, 'backups');
    fs.mkdirSync(this.backupsDir, { recursive: true });
    this.takeSnapshot = takeSnapshot;
    this.restoreSnapshot = restoreSnapshot;
    this.saveTimer = null;
    this.backupTimer = null;
    this.lastBackupAt = 0;
    this.dirty = false;
  }

  /** Read previous session and decide whether it was a clean exit. */
  readStartup() {
    if (!fs.existsSync(this.file)) return { snapshot: null, crashed: false };
    const snap = readJson(this.file, null);
    if (!snap || !Array.isArray(snap.windows) || snap.windows.length === 0) return { snapshot: null, crashed: false };
    return { snapshot: snap, crashed: snap.clean === false };
  }

  _build(clean) {
    const snap = this.takeSnapshot();
    snap.version = 1;
    snap.savedAt = Date.now();
    snap.clean = !!clean;
    return snap;
  }

  scheduleSave() {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try { this.saveNow(false); } catch (err) { log().warn('session save failed', err.message); }
    }, 900);
    if (this.saveTimer.unref) this.saveTimer.unref();
  }

  saveNow(clean = false) {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    const snap = this._build(clean);
    try { atomicWriteJson(this.file, snap); this.dirty = false; } catch (err) { log().warn('session save failed', err.message); }
    return snap;
  }

  createBackup(reason = 'auto') {
    const snap = this._build(true);
    snap.backupReason = reason;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(this.backupsDir, `backup-${stamp}-${reason}.json`);
    atomicWriteJson(file, snap);
    this.lastBackupAt = snap.savedAt;
    this._rotate();
    this.emit('backup-created', { file, reason, savedAt: snap.savedAt });
    return { file, savedAt: snap.savedAt, reason, tabs: this._countTabs(snap) };
  }

  // Snapshots store workspaces as an object keyed by workspace id ({ [wsId]: { activeTabId, tabs: [...] } });
  // tolerate arrays too so older or hand-edited backups never break backup listing/rotation.
  _countTabs(snap) {
    let n = 0;
    for (const w of Array.isArray(snap && snap.windows) ? snap.windows : []) {
      const wsMap = w && w.workspaces;
      const list = Array.isArray(wsMap) ? wsMap : Object.values(wsMap && typeof wsMap === 'object' ? wsMap : {});
      for (const ws of list) n += ws && Array.isArray(ws.tabs) ? ws.tabs.length : 0;
    }
    return n;
  }

  _backupFiles() {
    try { return fs.readdirSync(this.backupsDir).filter((f) => /^backup-.*\.json$/.test(f)).map((f) => path.join(this.backupsDir, f)); } catch (_) { return []; }
  }

  listBackups() {
    const out = [];
    for (const file of this._backupFiles()) {
      const data = readJson(file, null);
      if (!data) continue;
      out.push({ file: path.basename(file), savedAt: data.savedAt || 0, reason: data.backupReason || 'auto', tabs: this._countTabs(data), windows: (data.windows || []).length });
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }

  _rotate() {
    const keep = Math.max(2, Math.min(100, Number(this.ctx.settings.get('backups.keep', 12)) || 12));
    const autos = this.listBackups().filter((b) => b.reason === 'auto');
    for (const b of autos.slice(keep)) {
      try { fs.unlinkSync(path.join(this.backupsDir, b.file)); } catch (_) { /* ignore */ }
    }
  }

  restoreBackup(fileName) {
    const safe = path.basename(String(fileName || ''));
    if (!/^backup-.*\.json$/.test(safe)) throw new Error('Некорректное имя резервной копии');
    const file = path.join(this.backupsDir, safe);
    const snap = readJson(file, null);
    if (!snap || !Array.isArray(snap.windows)) throw new Error('Резервная копия повреждена');
    // Safety copy of the current state before replacing it.
    try { this.createBackup('before-restore'); } catch (_) { /* non-fatal */ }
    this.restoreSnapshot(snap);
    this.saveNow(false);
    return { ok: true, savedAt: snap.savedAt || 0, tabs: this._countTabs(snap) };
  }

  restartTimers() {
    if (this.backupTimer) { clearInterval(this.backupTimer); this.backupTimer = null; }
    if (!this.ctx.settings.get('backups.auto', true)) return;
    const minutes = Math.max(1, Math.min(240, Number(this.ctx.settings.get('backups.intervalMinutes', 5)) || 5));
    this.backupTimer = setInterval(() => {
      try { this.createBackup('auto'); } catch (err) { log().warn('auto backup failed', err.message); }
    }, minutes * 60 * 1000);
    if (this.backupTimer.unref) this.backupTimer.unref();
  }

  stop() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    if (this.backupTimer) { clearInterval(this.backupTimer); this.backupTimer = null; }
  }
}

module.exports = { SessionStore };
