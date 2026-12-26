'use strict';
// Bridge for internal pages (pelix://newtab, settings, downloads, history, …). Sandboxed + contextIsolated.
const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Set();
ipcRenderer.on('pelix:event', (_event, msg) => {
  for (const fn of [...listeners]) {
    try { fn(msg); } catch (err) { console.error('[pelix-page] listener error', err); }
  }
});

contextBridge.exposeInMainWorld('pelix', {
  call(method, payload) { return ipcRenderer.invoke('pelix:call', String(method), payload === undefined ? {} : payload); },
  onEvent(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  platform: process.platform || 'win32'
});
