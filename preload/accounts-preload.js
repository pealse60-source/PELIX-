'use strict';
// Minimal bridge for the account chooser window (pelix://accounts/). Sandboxed + contextIsolated.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pelixAccounts', {
  getInfo: () => ipcRenderer.invoke('pelix:accounts-info').catch(() => ({ ok: false })),
  create: (payload) => ipcRenderer.invoke('pelix:accounts-create', payload || {}).catch((err) => ({ ok: false, error: String(err && err.message ? err.message : err) })),
  choose: (payload) => ipcRenderer.invoke('pelix:accounts-choose', payload || {}).catch((err) => ({ ok: false, error: String(err && err.message ? err.message : err) })),
  window: (cmd) => ipcRenderer.invoke('pelix:accounts-window', { cmd: String(cmd || '') }).catch(() => ({ ok: false }))
});
