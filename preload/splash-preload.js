'use strict';
// Minimal bridge for the local splash window (pelix://splash/). Sandboxed + contextIsolated.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pelixSplash', {
  getInfo: () => ipcRenderer.invoke('pelix:splash-info').catch(() => ({ ok: false })),
  skip: () => ipcRenderer.send('pelix:splash-skip'),
  onProgress: (fn) => {
    if (typeof fn !== 'function') return () => {};
    const h = (_e, p) => { try { fn(p); } catch (_) {} };
    ipcRenderer.on('pelix:splash-progress', h);
    return () => ipcRenderer.removeListener('pelix:splash-progress', h);
  }
});
