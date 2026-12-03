// 只暴露需要的檔案與更新 API
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('invoiceAPI', {
  loadDb: () => ipcRenderer.invoke('db:load'),
  saveDb: (bytes) => ipcRenderer.invoke('db:save', bytes),
  exportDb: (bytes) => ipcRenderer.invoke('db:export', bytes),
  importDb: () => ipcRenderer.invoke('db:import'),
  info: () => ipcRenderer.invoke('app:info'),
  reveal: () => ipcRenderer.invoke('app:reveal'),
  copyImage: (dataUrl) => ipcRenderer.invoke('app:copy-image', dataUrl),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  applyUpdate: () => ipcRenderer.invoke('update:apply'),
  openRelease: (page) => ipcRenderer.invoke('update:open', page),
  debugApplyFile: (file) => ipcRenderer.invoke('debug:apply-file', file),
  onUpdateProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('update:progress', handler);
    return () => ipcRenderer.removeListener('update:progress', handler);
  },
});