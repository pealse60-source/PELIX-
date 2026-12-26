'use strict';
// Minimal bridge for privileged browser UI (chrome bar, side panel, overlay).
// Sandboxed + contextIsolated: the page only gets two functions.
const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Set();
ipcRenderer.on('pelix:event', (_event, msg) => {
  for (const fn of [...listeners]) {
    try { fn(msg); } catch (err) { console.error('[pelix-ui] listener error', err); }
  }
});

contextBridge.exposeInMainWorld('pelixChrome', {
  call(method, payload) { return ipcRenderer.invoke('pelix:call', String(method), payload === undefined ? {} : payload); },
  onEvent(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  platform: process.platform || 'win32'
});
