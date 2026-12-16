const { resolveEmulatorFpsTarget } = require('../display-engine.cjs');

/**
 * Registers isolated lifecycle, frame, and input IPC channels for the Virtual Android Engine.
 * Does not touch physical-device mirroring, scrcpy, or keymap channels.
 */
function registerVirtualEngineIpc(ipcMain, { manager, dialog, getWindow, getDisplayInfo, displayEngine, gpuEngine } = {}) {
  if (!ipcMain || !manager) {
    throw new Error('registerVirtualEngineIpc requires ipcMain and manager.');
  }

  // Host display refresh rate (never fabricated)
  ipcMain.handle('desk:virtual-display-info', async () => {
    if (typeof getDisplayInfo === 'function') {
      return getDisplayInfo();
    }
    return { primaryHz: 60, displays: [] };
  });

  ipcMain.handle('desk:virtual-set-display-prefs', async (_event, patch = {}) => {
    if (displayEngine) {
      return displayEngine.setPreferences(patch);
    }
    return typeof getDisplayInfo === 'function' ? getDisplayInfo() : { primaryHz: 60, displays: [] };
  });

  ipcMain.handle('desk:virtual-fps-target', async (_event, requestedFps = 60, profileId = 'balanced') => {
    const info = typeof getDisplayInfo === 'function' ? getDisplayInfo() : { primaryHz: 60 };
    return resolveEmulatorFpsTarget(requestedFps, info.primaryHz || 60, profileId);
  });

  // Lifecycle
  ipcMain.handle('desk:virtual-list', async () => {
    return { instances: manager.list() };
  });

  ipcMain.handle('desk:virtual-create', async (_event, config) => {
    const instance = await manager.create(config);
    return { instance };
  });

  ipcMain.handle('desk:virtual-update', async (_event, instanceId, patch) => {
    const instance = await manager.updateInstance(instanceId, patch);
    return { instance };
  });

  ipcMain.handle('desk:virtual-clone', async (_event, instanceId, options) => {
    const instance = await manager.cloneInstance(instanceId, options);
    return { instance };
  });

  ipcMain.handle('desk:virtual-delete', async (_event, instanceId, options) => {
    return manager.deleteInstance(instanceId, options);
  });

  ipcMain.handle('desk:virtual-start', async (_event, instanceId, options) => {
    const instance = await manager.start(instanceId, options);
    return { instance };
  });

  ipcMain.handle('desk:virtual-stop', async (_event, instanceId, options) => {
    return manager.stop(instanceId, options);
  });

  ipcMain.handle('desk:virtual-status', async (_event, instanceId) => {
    const instance = manager.status(instanceId);
    return { instance };
  });

  ipcMain.handle('desk:virtual-install', async (_event, instanceId, apkPath) => {
    let targetApk = apkPath;
    if (!targetApk && dialog) {
      const choice = await dialog.showOpenDialog(getWindow?.(), {
        title: 'Choose APK for Virtual Android',
        properties: ['openFile'],
        filters: [{ name: 'Android packages', extensions: ['apk'] }]
      });
      if (choice.canceled || !choice.filePaths[0]) {
        return { canceled: true };
      }
      targetApk = choice.filePaths[0];
    }
    return manager.installApk(instanceId, targetApk);
  });

  // Frame streaming & metrics
  ipcMain.handle('desk:virtual-frame-start', async (_event, instanceId, formatOptions = {}) => {
    const summary = manager.status(instanceId);
    if (summary.state !== 'running') {
      return { started: false, reason: 'not_running' };
    }
    const client = manager.getGrpcClient(instanceId);
    return manager.frameStream.start(instanceId, client, formatOptions);
  });

  ipcMain.handle('desk:virtual-frame-stop', async (_event, instanceId) => {
    return { stopped: manager.frameStream.stop(instanceId) };
  });

  ipcMain.handle('desk:virtual-frame', async (_event, instanceId) => {
    return {
      frame: manager.frameStream.consumeLatestFrame(instanceId),
      metrics: manager.frameStream.getMetrics(instanceId)
    };
  });

  // Isolated H.264 stream (Phase 7.2 / Phase 4)
  ipcMain.handle('desk:virtual-h264-start', async (_event, instanceId, options = {}) => {
    const summary = manager.status(instanceId);
    if (summary.state !== 'running' || !summary.adbSerial) {
      return { started: false, reason: 'not_running' };
    }
    return manager.h264Stream.start(instanceId, summary.adbSerial, options);
  });

  ipcMain.handle('desk:virtual-h264-stop', async (_event, instanceId) => {
    return { stopped: await manager.h264Stream.stop(instanceId) };
  });

  // Isolated gRPC Audio stream (Virtual Android only)
  ipcMain.handle('desk:virtual-audio-start', async (_event, instanceId, formatOptions = {}) => {
    const summary = manager.status(instanceId);
    if (summary.state !== 'running') {
      return { started: false, reason: 'not_running' };
    }
    try {
      const client = manager.getGrpcClient(instanceId);
      return manager.audioStream.start(instanceId, client, formatOptions);
    } catch (err) {
      return { started: false, reason: 'grpc_unavailable', message: err?.message || 'gRPC client unavailable.' };
    }
  });

  ipcMain.handle('desk:virtual-audio-stop', async (_event, instanceId) => {
    return { stopped: manager.audioStream.stop(instanceId) };
  });

  // Google Play Store & Virtual Apps
  ipcMain.handle('desk:virtual-boot-status', async (_event, instanceId) => {
    return manager.getBootStatus(instanceId);
  });

  ipcMain.handle('desk:virtual-list-apps', async (_event, instanceId, options) => {
    return manager.listApps(instanceId, options);
  });

  ipcMain.handle('desk:virtual-launch-app', async (_event, instanceId, packageName) => {
    return manager.launchApp(instanceId, packageName);
  });

  ipcMain.handle('desk:virtual-open-playstore', async (_event, instanceId) => {
    return manager.launchApp(instanceId, 'com.android.vending');
  });

  // Multi-touch & keyboard input
  ipcMain.handle('desk:virtual-touch-down', async (_event, instanceId, pointerId, x, y) => {
    return manager.inputEngine.touchDown(instanceId, pointerId, x, y);
  });

  ipcMain.handle('desk:virtual-touch-move', async (_event, instanceId, pointerId, x, y) => {
    return manager.inputEngine.touchMove(instanceId, pointerId, x, y);
  });

  ipcMain.handle('desk:virtual-touch-up', async (_event, instanceId, pointerId, x, y) => {
    return manager.inputEngine.touchUp(instanceId, pointerId, x, y);
  });

  ipcMain.handle('desk:virtual-touch-tap', async (_event, instanceId, pointerId, x, y) => {
    return manager.inputEngine.tap(instanceId, pointerId, x, y);
  });

  ipcMain.handle('desk:virtual-touch-swipe', async (_event, instanceId, x1, y1, x2, y2, durationMs) => {
    return manager.inputEngine.swipe(instanceId, x1, y1, x2, y2, durationMs);
  });

  ipcMain.handle('desk:virtual-touch-release-all', async (_event, instanceId) => {
    return manager.inputEngine.releaseAll(instanceId);
  });

  ipcMain.handle('desk:virtual-key-event', async (_event, instanceId, action, keycode, key) => {
    return manager.inputEngine.keyEvent(instanceId, action, keycode, key);
  });

  ipcMain.handle('desk:virtual-key-text', async (_event, instanceId, text) => {
    return manager.inputEngine.keyText(instanceId, text);
  });

  ipcMain.handle('desk:virtual-restart', async (_event, instanceId, options) => {
    const instance = await manager.restart(instanceId, options);
    return { instance };
  });

  ipcMain.handle('desk:virtual-logs', async (_event, instanceId) => {
    return manager.getEmulatorLogs(instanceId);
  });

  ipcMain.handle('desk:virtual-snapshots', async (_event, instanceId) => {
    return manager.listSnapshots(instanceId);
  });

  ipcMain.handle('desk:virtual-snapshot-save', async (_event, instanceId, name) => {
    return manager.saveSnapshot(instanceId, name);
  });

  ipcMain.handle('desk:virtual-snapshot-load', async (_event, instanceId, name) => {
    return manager.loadSnapshot(instanceId, name);
  });

  ipcMain.handle('desk:virtual-gpu-state', async () => {
    return gpuEngine ? gpuEngine.getState() : { gpus: [], choices: [], backends: [], gpuSelection: 'auto', backendMode: 'auto' };
  });

  ipcMain.handle('desk:virtual-gpu-set', async (_event, patch = {}) => {
    if (!gpuEngine) throw new Error('GPU engine is unavailable.');
    return gpuEngine.setPreferences(patch);
  });

  ipcMain.handle('desk:virtual-gpu-telemetry', async () => {
    return gpuEngine ? gpuEngine.probeTelemetry() : { gpus: [], nvidia: null, ram: null };
  });
}

module.exports = {
  registerVirtualEngineIpc
};
