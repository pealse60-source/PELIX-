'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { app, shell } = require('electron');
const { JsonStore } = require('./store');
const { log } = require('./logger');

const ACTIVE_STATES = new Set(['queued', 'downloading', 'paused']);
const FINISHED_STATES = new Set(['completed', 'cancelled', 'interrupted']);

function uniquePath(dir, filename) {
  const base = path.basename(filename || 'download').replace(/[<>:"|?*\u0000-\u001f]/g, '_') || 'download';
  let target = path.join(dir, base);
  if (!fs.existsSync(target)) return target;
  const ext = path.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  for (let i = 1; i < 10000; i++) {
    target = path.join(dir, `${stem} (${i})${ext}`);
    if (!fs.existsSync(target)) return target;
  }
  return path.join(dir, `${stem} (${Date.now()})${ext}`);
}

function findMpCmdRun() {
  const candidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe'),
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows Defender', 'Platform')
  ];
  if (fs.existsSync(candidates[0])) return candidates[0];
  try {
    const platformDir = candidates[1];
    if (fs.existsSync(platformDir)) {
      const versions = fs.readdirSync(platformDir).filter((d) => /^\d+\.\d+/.test(d)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      for (let i = versions.length - 1; i >= 0; i--) {
        const p = path.join(platformDir, versions[i], 'MpCmdRun.exe');
        if (fs.existsSync(p)) return p;
      }
    }
  } catch (_) { /* ignore */ }
  return null;
}

class DownloadManager extends EventEmitter {
  constructor(ctx, options = {}) {
    super();
    this.ctx = ctx;
    this.dir = path.join(ctx.dir, 'downloads.json');
    this.store = new JsonStore(this.dir, { items: [] }, { autosaveMs: 0 });
    this.store.on('error', () => {});
    this.runtime = new Map(); // record id → { item, pausedByUser, lastBytes, lastTime, speed }
    this.sessionCleanups = [];
    this.privateRecords = [];
    this._saveTimer = null;
    // Anything that was in-flight when the app last closed cannot be resumed by Chromium.
    for (const rec of this.store.data.items) {
      if (ACTIVE_STATES.has(rec.state)) rec.state = 'interrupted';
      if (rec.scanStatus === 'scanning' || rec.scanStatus === 'pending') rec.scanStatus = 'not_scanned';
    }
    this.saveNow();
  }

  get records() { return this.store.data.items; }
  get downloadDir() {
    const configured = this.ctx.settings.get('downloads.directory', '');
    if (configured) { try { fs.mkdirSync(configured, { recursive: true }); return configured; } catch (_) { /* fall back */ } }
    const fallback = path.join(app.getPath('downloads'), 'PELIX');
    try { fs.mkdirSync(fallback, { recursive: true }); } catch (_) { /* ignore */ }
    return fallback;
  }
  get maxConcurrent() { return Math.max(1, Math.min(8, Number(this.ctx.settings.get('downloads.maxConcurrent', 3)) || 3)); }

  attachSession(ses, { isPrivate = false } = {}) {
    const handler = (event, item, webContents) => this._onWillDownload(event, item, webContents, isPrivate);
    ses.on('will-download', handler);
    this.sessionCleanups.push(() => { try { ses.removeListener('will-download', handler); } catch (_) {} });
  }

  _emit() { this.emit('changed'); }
  scheduleSave() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => { this._saveTimer = null; this.saveNow(); }, 400);
    if (this._saveTimer.unref) this._saveTimer.unref();
  }
  saveNow() {
    if (this._saveTimer) { clearTimeout(this._saveTimer); this._saveTimer = null; }
    this.store.data.items = this.records.filter((r) => !r.private).slice(0, 600);
    try { this.store.save(); } catch (err) { log().warn('downloads save failed', err.message); }
  }

  _onWillDownload(event, item, webContents, isPrivate) {
    const id = `dl-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const ask = !!this.ctx.settings.get('downloads.askWhereToSave', false);
    const rec = {
      id, url: item.getURL(), finalUrl: item.getURL(), filename: path.basename(item.getFilename() || 'download'),
      mime: item.getMimeType(), totalBytes: item.getTotalBytes() || 0, receivedBytes: 0,
      state: 'queued', savePath: '', startedAt: Date.now(), finishedAt: 0, speed: 0,
      private: !!isPrivate, scanStatus: 'not_scanned', scanDetail: '', dangerType: item.getSafetyCheckForHttp ? 'unknown' : ''
    };
    fs.mkdirSync(this.downloadDir, { recursive: true });
    if (!ask) {
      rec.savePath = uniquePath(this.downloadDir, rec.filename);
      item.setSavePath(rec.savePath);
    } else {
      rec.savePath = path.join(this.downloadDir, rec.filename);
      item.setSaveDialogOptions({ defaultPath: rec.savePath });
    }
    this.records.unshift(rec);
    const rt = { item, pausedByUser: false, lastBytes: 0, lastTime: Date.now(), speed: 0 };
    this.runtime.set(id, rt);

    // Queueing: pause immediately when all slots are busy. Otherwise let it run.
    if (this._activeCount() >= this.maxConcurrent) {
      rec.state = 'queued';
      try { item.pause(); } catch (_) { /* ignore */ }
    } else {
      rec.state = 'downloading';
    }

    item.on('updated', (_e, state) => {
      try {
        if (rt.pausedByUser) return;
        rec.receivedBytes = item.getReceivedBytes();
        const total = item.getTotalBytes();
        if (total > 0) rec.totalBytes = total;
        const now = Date.now();
        const dt = (now - rt.lastTime) / 1000;
        if (dt >= 0.35) {
          rt.speed = Math.max(0, (rec.receivedBytes - rt.lastBytes) / dt);
          rt.lastBytes = rec.receivedBytes; rt.lastTime = now;
        }
        rec.speed = Math.round(rt.speed);
        if (rec.state === 'queued' || rec.state === 'downloading') {
          rec.state = state === 'interrupted' ? 'interrupted' : (item.isPaused() ? 'queued' : 'downloading');
        }
        if (item.getSavePath && item.getSavePath()) rec.savePath = item.getSavePath();
        this.scheduleSave();
        this._emit();
      } catch (err) { log().warn('download update error', err.message); }
    });

    item.on('done', (_e, state) => {
      try {
        rec.receivedBytes = item.getReceivedBytes();
        const total = item.getTotalBytes();
        if (total > 0) rec.totalBytes = total;
        rec.finishedAt = Date.now();
        rec.speed = 0;
        try { const sp = item.getSavePath(); if (sp) rec.savePath = sp; } catch (_) {}
        this.runtime.delete(id);
        if (state === 'completed') {
          if (!rec.totalBytes) rec.totalBytes = rec.receivedBytes;
          rec.state = 'completed';
          try { if (this.ctx.app && this.ctx.app.windows) this.ctx.app.windows.broadcastSound('downloadDone'); } catch (_) {}
          this._markOfTheWeb(rec);
          if (this.ctx.settings.get('downloads.autoScan', true)) this.scanFile(id);
          else rec.scanStatus = 'not_scanned';
        } else if (state === 'cancelled') {
          rec.state = 'cancelled';
        } else {
          rec.state = 'interrupted';
        }
        this.saveNow();
        this._emit();
        this.pumpQueue();
      } catch (err) { log().warn('download done error', err.message); }
    });

    this.saveNow();
    this._emit();
  }

  _activeCount() {
    let n = 0;
    for (const rec of this.records) if (rec.state === 'downloading' && this.runtime.has(rec.id)) n++;
    return n;
  }

  pumpQueue() {
    let active = this._activeCount();
    // Iterate oldest queued first.
    const queued = this.records.filter((r) => r.state === 'queued' && this.runtime.has(r.id)).sort((a, b) => a.startedAt - b.startedAt);
    for (const rec of queued) {
      if (active >= this.maxConcurrent) break;
      const rt = this.runtime.get(rec.id);
      if (!rt || rt.pausedByUser) continue;
      try {
        rec.state = 'downloading';
        rt.lastTime = Date.now(); rt.lastBytes = rec.receivedBytes;
        rt.item.resume();
        active++;
      } catch (err) {
        log().warn('download resume failed', err.message);
      }
    }
  }

  pause(id) {
    const rec = this.find(id); const rt = this.runtime.get(id);
    if (!rec || !rt || !ACTIVE_STATES.has(rec.state)) return false;
    if (rec.state === 'paused') return true;
    rt.pausedByUser = true;
    rec.state = 'paused'; rec.speed = 0;
    try { rt.item.pause(); } catch (_) {}
    this.scheduleSave(); this._emit();
    return true;
  }

  resume(id) {
    const rec = this.find(id); const rt = this.runtime.get(id);
    if (!rec || !rt || rec.state !== 'paused') return false;
    rt.pausedByUser = false;
    rec.state = 'queued';
    this.pumpQueue();
    // If a slot was free, pumpQueue resumed it and set state to downloading.
    this.scheduleSave(); this._emit();
    return true;
  }

  cancel(id) {
    const rec = this.find(id); const rt = this.runtime.get(id);
    if (!rec) return false;
    if (rt && ACTIVE_STATES.has(rec.state)) {
      rt.pausedByUser = true;
      try { rt.item.cancel(); } catch (_) {}
      return true;
    }
    return false;
  }

  retry(id) {
    const rec = this.find(id);
    if (!rec) return { ok: false, error: 'Запись не найдена' };
    if (this.runtime.has(id)) return { ok: false, error: 'Загрузка ещё выполняется' };
    try {
      this.ctx.session.downloadURL(rec.url);
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
  }

  remove(id) {
    const idx = this.records.findIndex((r) => r.id === id);
    if (idx < 0) return false;
    if (this.runtime.has(id) || ACTIVE_STATES.has(this.records[idx].state)) return false;
    this.records.splice(idx, 1);
    this.saveNow(); this._emit();
    return true;
  }

  clearFinished() {
    const kept = this.records.filter((r) => ACTIVE_STATES.has(r.state) || this.runtime.has(r.id));
    const removed = this.records.length - kept.length;
    this.store.data.items = kept;
    this.saveNow(); this._emit();
    return removed;
  }

  /** Remove every ephemeral private-window download record (called when a private window closes). */
  dropAllPrivate() {
    const before = this.records.length;
    for (let i = this.records.length - 1; i >= 0; i--) {
      if (this.records[i].private) {
        const rt = this.runtime.get(this.records[i].id);
        if (rt && rt.item) { try { rt.item.cancel(); } catch (_) {} }
        this.runtime.delete(this.records[i].id);
        this.records.splice(i, 1);
      }
    }
    if (this.records.length !== before) this._emit();
    return before - this.records.length;
  }

  find(id) { return this.records.find((r) => r.id === id) || null; }

  _markOfTheWeb(rec) {
    // Adds the standard Zone.Identifier ADS so Windows/Defender treat the file as downloaded from the internet.
    if (!rec.savePath || !/^https?:/i.test(rec.url)) return;
    try {
      const host = new URL(rec.url).hostname;
      fs.writeFileSync(`${rec.savePath}:Zone.Identifier`, `[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=${rec.url}\r\nReferrerUrl=${host}\r\n`, 'utf8');
    } catch (_) { /* not all filesystems support ADS */ }
  }

  async scanFile(id) {
    const rec = this.find(id);
    if (!rec) return { ok: false, error: 'Запись не найдена' };
    if (rec.state !== 'completed' || !rec.savePath || !fs.existsSync(rec.savePath)) {
      rec.scanStatus = 'unavailable'; rec.scanDetail = 'file_missing';
      this.saveNow(); this._emit();
      return { ok: false, error: 'Файл не найден' };
    }
    const exe = findMpCmdRun();
    if (!exe) {
      rec.scanStatus = 'unavailable'; rec.scanDetail = 'defender_not_found';
      this.saveNow(); this._emit();
      return { ok: false, status: 'unavailable', error: 'Microsoft Defender (MpCmdRun.exe) не найден' };
    }
    rec.scanStatus = 'scanning'; rec.scanDetail = '';
    this._emit();
    const { execFile } = require('child_process');
    return new Promise((resolve) => {
      execFile(exe, ['-Scan', '-ScanType', '3', '-File', rec.savePath, '-DisableRemediation'], { timeout: 180000, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
        const out = `${stdout || ''}\n${stderr || ''}`.trim();
        if (!err) {
          rec.scanStatus = 'clean'; rec.scanDetail = 'exit_code_0';
        } else if (err.code === 2) {
          rec.scanStatus = 'threat'; rec.scanDetail = 'exit_code_2';
        } else {
          rec.scanStatus = 'unavailable'; rec.scanDetail = `exit_code_${err.code === undefined ? 'timeout' : err.code}`;
          if (out) log().info('Defender scan output', out.slice(0, 400));
        }
        this.saveNow(); this._emit();
        resolve({ ok: rec.scanStatus === 'clean', status: rec.scanStatus, detail: rec.scanDetail });
      });
    });
  }

  openFolder(id) {
    const rec = this.find(id);
    const target = rec && rec.savePath ? rec.savePath : this.downloadDir;
    if (rec && rec.savePath && fs.existsSync(rec.savePath)) { shell.showItemInFolder(rec.savePath); return true; }
    shell.openPath(this.downloadDir);
    return false;
  }

  async openFile(id) {
    const rec = this.find(id);
    if (!rec || !rec.savePath || !fs.existsSync(rec.savePath)) return { ok: false, error: 'Файл не найден' };
    const err = await shell.openPath(rec.savePath);
    return err ? { ok: false, error: err } : { ok: true };
  }

  setMaxConcurrent(n) {
    const v = Math.max(1, Math.min(8, Number(n) || 3));
    this.ctx.settings.set('downloads.maxConcurrent', v, { immediate: true });
    this.pumpQueue();
    return v;
  }

  getSnapshot() {
    const items = this.records.map((rec) => {
      const rt = this.runtime.get(rec.id);
      return {
        id: rec.id, url: rec.url, filename: rec.filename, mime: rec.mime, totalBytes: rec.totalBytes, receivedBytes: rec.receivedBytes,
        state: rec.state, savePath: rec.savePath, startedAt: rec.startedAt, finishedAt: rec.finishedAt,
        speed: rec.speed || (rt ? Math.round(rt.speed) : 0), private: !!rec.private,
        scanStatus: rec.scanStatus || 'not_scanned', scanDetail: rec.scanDetail || '',
        canPause: !!rt && (rec.state === 'downloading' || rec.state === 'queued'),
        canResume: !!rt && rec.state === 'paused',
        canCancel: !!rt && ACTIVE_STATES.has(rec.state)
      };
    });
    const active = items.filter((i) => ACTIVE_STATES.has(i.state));
    return {
      items, activeCount: active.length,
      downloadingCount: items.filter((i) => i.state === 'downloading').length,
      queuedCount: items.filter((i) => i.state === 'queued').length,
      pausedCount: items.filter((i) => i.state === 'paused').length,
      directory: this.downloadDir, maxConcurrent: this.maxConcurrent,
      askWhereToSave: !!this.ctx.settings.get('downloads.askWhereToSave', false),
      autoScan: !!this.ctx.settings.get('downloads.autoScan', true),
      defenderAvailable: !!findMpCmdRun()
    };
  }

  dispose() {
    for (const c of this.sessionCleanups) { try { c(); } catch (_) {} }
    this.saveNow();
    this.removeAllListeners();
  }
}

module.exports = { DownloadManager, uniquePath, findMpCmdRun, ACTIVE_STATES, FINISHED_STATES };
