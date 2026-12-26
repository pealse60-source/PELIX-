'use strict';
// Real system metrics from Pelix.SysHelper.exe (only runs while a monitor consumer is active) + Electron app metrics.
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { app } = require('electron');
const { log } = require('./logger');

class SystemMonitor {
  constructor(appRoot, ctx) {
    this.appRoot = appRoot;
    this.ctx = ctx;
    this.helperPath = path.join(appRoot, 'helpers', 'bin', 'Pelix.SysHelper.exe');
    this.proc = null;
    this.latest = null;
    this.lastError = '';
    this.consumers = new Set();
    this.retryAt = 0;
    this.lastGpu = null;
  }

  _enabled() { return !!this.ctx.settings.get('modules.monitor', true); }

  setConsumer(id, active) {
    if (active) this.consumers.add(id); else this.consumers.delete(id);
    this._sync();
  }

  _sync() {
    const shouldRun = this.consumers.size > 0 && this._enabled();
    if (shouldRun && !this.proc) {
      if (Date.now() < this.retryAt) return;
      this._start();
    } else if (!shouldRun && this.proc) {
      this._stop();
    }
  }

  _start() {
    if (!fs.existsSync(this.helperPath)) {
      this.lastError = 'helper_missing';
      this.retryAt = Date.now() + 60000;
      return;
    }
    try {
      const proc = spawn(this.helperPath, ['--stdin', '--interval', '1500'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      this.proc = proc;
      this.lastError = '';
      let buf = '';
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
          if (!line) continue;
          try {
            const sample = JSON.parse(line);
            if (!sample.gpu) sample.gpu = null;
            this.latest = sample;
            if (sample.gpu) this.lastGpu = sample.gpu;
          } catch (_) { /* ignore malformed line */ }
        }
      });
      proc.stderr.on('data', (d) => { this.lastError = String(d).slice(0, 300); });
      proc.on('error', (err) => { this.lastError = err.message; log().warn('SysHelper error', err.message); });
      proc.on('exit', (code) => {
        if (this.proc === proc) this.proc = null;
        if (code !== 0 && code !== null) { this.retryAt = Date.now() + 15000; log().warn('SysHelper exited', code); }
        // If consumers still need data, restart after backoff.
        if (this.consumers.size > 0 && this._enabled()) setTimeout(() => this._sync(), 2000).unref?.();
      });
    } catch (err) {
      this.lastError = err.message; this.retryAt = Date.now() + 15000;
    }
  }

  _stop() {
    const proc = this.proc;
    this.proc = null;
    if (proc) {
      try { proc.stdin.end(); } catch (_) {}
      try { proc.kill(); } catch (_) {}
    }
  }

  moduleChanged() { this._sync(); }

  browserMetrics() {
    let memoryMb = 0, cpu = 0, processes = 0;
    const perType = {};
    try {
      for (const m of app.getAppMetrics()) {
        processes++;
        memoryMb += (m.memory ? m.memory.workingSetSize : 0) / 1024;
        cpu += m.cpu ? m.cpu.percentCPUUsage : 0;
        const t = m.type || 'Other';
        if (!perType[t]) perType[t] = { count: 0, memoryMb: 0 };
        perType[t].count++;
        perType[t].memoryMb += (m.memory ? m.memory.workingSetSize : 0) / 1024;
      }
      cpu = Math.round(cpu * 10) / 10;
    } catch (_) { /* ignore */ }
    const tabs = this.ctx.windowManager ? this.ctx.windowManager.tabStatsForContext(this.ctx) : { active: 0, sleeping: 0, total: 0 };
    return { memoryMb: Math.round(memoryMb * 10) / 10, cpuPercent: cpu, processes, perType, tabs };
  }

  /** Latest snapshot without starting the helper process. */
  peek() {
    return {
      timestamp: Date.now(),
      system: this.latest || null,
      gpu: (this.latest && this.latest.gpu) || this.lastGpu || null,
      browser: this.browserMetrics(),
      helperRunning: !!this.proc,
      error: this.lastError || (fs.existsSync(this.helperPath) ? '' : 'helper_missing'),
      enabled: this._enabled()
    };
  }

  getSample() {
    this._sync();
    return this.peek();
  }

  dispose() { this._stop(); this.consumers.clear(); }
}

module.exports = { SystemMonitor };
