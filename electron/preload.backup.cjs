const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('androidDesk', {
  getStatus: () => ipcRenderer.invoke('desk:status'),
  refresh: () => ipcRenderer.invoke('desk:refresh'),
  startEmulator: name => ipcRenderer.invoke('desk:start-emulator', name),
  stopEmulator: serial => ipcRenderer.invoke('desk:stop-emulator', serial),
  installApk: serial => ipcRenderer.invoke('desk:install-apk', serial),
  screenshot: serial => ipcRenderer.invoke('desk:screenshot', serial),
  mirrorFrame: serial => ipcRenderer.invoke('desk:mirror-frame', serial),
  mirrorTap: (serial, x, y) => ipcRenderer.invoke('desk:mirror-tap', serial, x, y),
  mirrorSwipe: (serial, startX, startY, endX, endY, duration = 300) =>
    ipcRenderer.invoke('desk:mirror-swipe', serial, startX, startY, endX, endY, duration),
  mirrorText: (serial, text) => ipcRenderer.invoke('desk:mirror-text', serial, text),
  mirrorKey: (serial, key) => ipcRenderer.invoke('desk:mirror-key', serial, key),
  startScrcpy: serial => ipcRenderer.invoke('desk:start-scrcpy', serial),
  stopScrcpy: serial => ipcRenderer.invoke('desk:stop-scrcpy', serial),
  openSdkManager: () => ipcRenderer.invoke('desk:open-sdk-manager'),
  onLog: callback => {
    if (typeof callback !== 'function') throw new TypeError('onLog requires a callback function.');
    const listener = (_event, entry) => callback(entry);
    ipcRenderer.on('desk:log', listener);
    return () => ipcRenderer.removeListener('desk:log', listener);
  }
});
