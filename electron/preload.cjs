const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('androidDesk', {
  // STATUS & DEVICE REFRESH
  getStatus: () => ipcRenderer.invoke('desk:status'),
  refresh: () => ipcRenderer.invoke('desk:refresh'),

  // DEVICE INFORMATION
  getDeviceInfo: serial =>
    ipcRenderer.invoke('desk:device-info', serial),

  // APP MANAGEMENT
  listApps: serial => ipcRenderer.invoke('desk:list-apps', serial),
  launchApp: (serial, packageName) =>
    ipcRenderer.invoke('desk:launch-app', serial, packageName),
  uninstallApp: (serial, packageName) =>
    ipcRenderer.invoke('desk:uninstall-app', serial, packageName),
  pushFile: serial => ipcRenderer.invoke('desk:push-file', serial),
  pullFile: serial => ipcRenderer.invoke('desk:pull-file', serial),
  rebootDevice: serial => ipcRenderer.invoke('desk:reboot-device', serial),
  shutdownDevice: serial => ipcRenderer.invoke('desk:shutdown-device', serial),

  // EMULATOR MANAGEMENT
  startEmulator: (name, profileId = 'balanced') =>
    ipcRenderer.invoke('desk:start-emulator', name, profileId),
  stopEmulator: serial =>
    ipcRenderer.invoke('desk:stop-emulator', serial),
  listSystemImages: () =>
    ipcRenderer.invoke('desk:list-system-images'),
  createAvd: (name, systemImage, device = 'pixel_7') =>
    ipcRenderer.invoke('desk:create-avd', name, systemImage, device),
  deleteAvd: name =>
    ipcRenderer.invoke('desk:delete-avd', name),

  // PERFORMANCE TELEMETRY
  getPerformanceTelemetry: serial =>
    ipcRenderer.invoke('desk:performance-telemetry', serial),

  // APK INSTALLATION
  installApk: serial =>
    ipcRenderer.invoke('desk:install-apk', serial),

  // SCREENSHOT
  screenshot: serial =>
    ipcRenderer.invoke('desk:screenshot', serial),

  // SCREEN MIRRORING
  mirrorFrame: serial =>
    ipcRenderer.invoke('desk:mirror-frame', serial),
  startStream: (serial, options = {}) =>
    ipcRenderer.invoke('desk:start-stream', serial, options),
  stopStream: serial =>
    ipcRenderer.invoke('desk:stop-stream', serial),
  resetStreamVideo: serial =>
    ipcRenderer.invoke('desk:reset-stream-video', serial),
  getDisplayInfo: () =>
    ipcRenderer.invoke('desk:get-display-info'),
  onStreamPacket: callback => {
    if (typeof callback !== 'function') throw new TypeError('onStreamPacket requires a callback.');
    const listener = (_event, packet) => callback(packet);
    ipcRenderer.on('desk:stream-packet', listener);
    return () => ipcRenderer.removeListener('desk:stream-packet', listener);
  },
  onStreamClosed: callback => {
    if (typeof callback !== 'function') throw new TypeError('onStreamClosed requires a callback.');
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('desk:stream-closed', listener);
    return () => ipcRenderer.removeListener('desk:stream-closed', listener);
  },
  onAudioPacket: callback => {
    if (typeof callback !== 'function') throw new TypeError('onAudioPacket requires a callback.');
    const listener = (_event, packet) => callback(packet);
    ipcRenderer.on('desk:audio-packet', listener);
    return () => ipcRenderer.removeListener('desk:audio-packet', listener);
  },
  mirrorTap: (serial, x, y, w, h) =>
    ipcRenderer.invoke('desk:mirror-tap', serial, x, y, w, h),
  mirrorTouch: (serial, action, pointerId, x, y, w, h) =>
    ipcRenderer.invoke('desk:mirror-touch', serial, action, pointerId, x, y, w, h),
  mirrorScroll: (serial, x, y, w, h, hScroll, vScroll) =>
    ipcRenderer.invoke('desk:mirror-scroll', serial, x, y, w, h, hScroll, vScroll),
  mirrorBackOrScreenOn: serial =>
    ipcRenderer.invoke('desk:mirror-back-or-screen-on', serial),
  mirrorKeyEvent: (serial, action, keycode, repeat = 0, metaState = 0) =>
    ipcRenderer.invoke('desk:mirror-key-event', serial, action, keycode, repeat, metaState),
  mirrorSwipe: (serial, startX, startY, endX, endY, duration = 300) =>
    ipcRenderer.invoke(
      'desk:mirror-swipe',
      serial,
      startX,
      startY,
      endX,
      endY,
      duration
    ),
  mirrorText: (serial, text) =>
    ipcRenderer.invoke('desk:mirror-text', serial, text),
  mirrorKey: (serial, key) =>
    ipcRenderer.invoke('desk:mirror-key', serial, key),

  // SCRCPY MANAGEMENT
  startScrcpy: (serial, options = {}) =>
    ipcRenderer.invoke('desk:start-scrcpy', serial, options),
  stopScrcpy: serial =>
    ipcRenderer.invoke('desk:stop-scrcpy', serial),

  // SDK MANAGER
  openSdkManager: () =>
    ipcRenderer.invoke('desk:open-sdk-manager'),

  // AUTO-UPDATE
  checkUpdate: () =>
    ipcRenderer.invoke('desk:check-update'),
  installUpdate: (downloadUrl, assetName) =>
    ipcRenderer.invoke('desk:install-update', downloadUrl, assetName),

  // LOCAL USER ACCOUNTS
  userGetState: () =>
    ipcRenderer.invoke('desk:user-get-state'),
  userRegister: (email, password, name) =>
    ipcRenderer.invoke('desk:user-register', email, password, name),
  userLogin: (email, password) =>
    ipcRenderer.invoke('desk:user-login', email, password),
  userRequestOtp: email =>
    ipcRenderer.invoke('desk:user-request-otp', email),
  userResetPassword: (email, otp, newPassword) =>
    ipcRenderer.invoke('desk:user-reset-password', email, otp, newPassword),
  userSaveData: (email, partialData) =>
    ipcRenderer.invoke('desk:user-save-data', email, partialData),
  userLogout: () =>
    ipcRenderer.invoke('desk:user-logout'),
  userRemove: email =>
    ipcRenderer.invoke('desk:user-remove', email),

  // GAME CONTROLS & KEYMAPPING
  keymapListProfiles: () =>
    ipcRenderer.invoke('desk:keymap-list-profiles'),
  keymapSaveProfile: profile =>
    ipcRenderer.invoke('desk:keymap-save-profile', profile),
  keymapDeleteProfile: profileId =>
    ipcRenderer.invoke('desk:keymap-delete-profile', profileId),
  keymapResetDefaults: () =>
    ipcRenderer.invoke('desk:keymap-reset-defaults'),
  keymapExportProfile: profile =>
    ipcRenderer.invoke('desk:keymap-export-profile', profile),
  keymapImportProfile: () =>
    ipcRenderer.invoke('desk:keymap-import-profile'),
  keymapTouchDown: (serial, x, y, legacyFallback = false, pointerId = 0, w, h) =>
    ipcRenderer.invoke('desk:keymap-touch-down', serial, x, y, legacyFallback, pointerId, w, h),
  keymapTouchMove: (serial, x, y, legacyFallback = false, pointerId = 0, w, h) =>
    ipcRenderer.invoke('desk:keymap-touch-move', serial, x, y, legacyFallback, pointerId, w, h),
  keymapTouchUp: (serial, x, y, legacyFallback = false, pointerId = 0, w, h) =>
    ipcRenderer.invoke('desk:keymap-touch-up', serial, x, y, legacyFallback, pointerId, w, h),
  keymapTap: (serial, x, y, pointerId = 9, w, h) =>
    ipcRenderer.invoke('desk:keymap-tap', serial, x, y, pointerId, w, h),
  keymapSwipe: (serial, x1, y1, x2, y2, duration = 220, w, h) =>
    ipcRenderer.invoke('desk:keymap-swipe', serial, x1, y1, x2, y2, duration, w, h),
  keymapStopSession: serial =>
    ipcRenderer.invoke('desk:keymap-session-stop', serial),

  // ACTIVITY LOG
  onLog: callback => {
    if (typeof callback !== 'function') {
      throw new TypeError('onLog requires a callback function.');
    }

    const listener = (_event, entry) => callback(entry);
    ipcRenderer.on('desk:log', listener);

    return () => {
      ipcRenderer.removeListener('desk:log', listener);
    };
  }
});
