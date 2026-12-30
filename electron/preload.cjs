// 画面側（window.desktop）に、更新の知らせと「再起動して更新」だけを渡す
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  onUpdateReady: (fn) => ipcRenderer.on('update-ready', (_e, version) => fn(version)),
  installUpdate: () => ipcRenderer.send('update-install'),
});
