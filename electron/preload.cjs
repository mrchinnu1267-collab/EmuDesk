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
  getDeviceOrientation: serial =>
    ipcRenderer.invoke('desk:get-device-orientation', serial),
  setDeviceOrientation: (serial, mode) =>
    ipcRenderer.invoke('desk:set-device-orientation', serial, mode),
  getDualDeviceStatus: (context = {}) =>
    ipcRenderer.invoke('desk:dual-device-status', context),
  setActiveDeviceTarget: targetType =>
    ipcRenderer.invoke('desk:set-active-device-target', targetType),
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

  // SDK MANAGER & BUILT-IN SDK CENTER
  openSdkManager: () =>
    ipcRenderer.invoke('desk:open-sdk-manager'),
  getSdkStatus: (verifyChecksums = false) =>
    ipcRenderer.invoke('desk:sdk-status', Boolean(verifyChecksums)),
  getSdkHealth: () =>
    ipcRenderer.invoke('desk:sdk-health'),
  getEmulatorCompatibility: () =>
    ipcRenderer.invoke('desk:emulator-compatibility'),
  restartAdb: () =>
    ipcRenderer.invoke('desk:adb-restart'),
  verifySdkIntegrity: () =>
    ipcRenderer.invoke('desk:sdk-verify'),
  repairSdk: () =>
    ipcRenderer.invoke('desk:sdk-repair'),
  installOptionalSdk: (options = {}) =>
    ipcRenderer.invoke('desk:sdk-install-optional', options),
  onSdkProgress: callback => {
    if (typeof callback !== 'function') {
      throw new TypeError('onSdkProgress requires a callback function.');
    }
    const listener = (_event, entry) => callback(entry);
    ipcRenderer.on('desk:sdk-progress', listener);
    return () => ipcRenderer.removeListener('desk:sdk-progress', listener);
  },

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

  // ISOLATED VIRTUAL ANDROID ENGINE
  virtual: {
    getDisplayInfo: () => ipcRenderer.invoke('desk:virtual-display-info'),
    setDisplayPreferences: patch => ipcRenderer.invoke('desk:virtual-set-display-prefs', patch),
    resolveFpsTarget: (requestedFps = 60, profileId = 'balanced') =>
      ipcRenderer.invoke('desk:virtual-fps-target', requestedFps, profileId),
    onDisplayChanged: callback => {
      if (typeof callback !== 'function') {
        throw new TypeError('onDisplayChanged requires a callback function.');
      }
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('desk:display-changed', listener);
      return () => ipcRenderer.removeListener('desk:display-changed', listener);
    },
    list: () => ipcRenderer.invoke('desk:virtual-list'),
    create: config => ipcRenderer.invoke('desk:virtual-create', config),
    update: (instanceId, patch) => ipcRenderer.invoke('desk:virtual-update', instanceId, patch),
    clone: (instanceId, options) => ipcRenderer.invoke('desk:virtual-clone', instanceId, options),
    delete: (instanceId, options) => ipcRenderer.invoke('desk:virtual-delete', instanceId, options),
    start: (instanceId, options) => ipcRenderer.invoke('desk:virtual-start', instanceId, options),
    stop: (instanceId, options) => ipcRenderer.invoke('desk:virtual-stop', instanceId, options),
    restart: (instanceId, options) => ipcRenderer.invoke('desk:virtual-restart', instanceId, options),
    getLogs: instanceId => ipcRenderer.invoke('desk:virtual-logs', instanceId),
    listSnapshots: instanceId => ipcRenderer.invoke('desk:virtual-snapshots', instanceId),
    saveSnapshot: (instanceId, name) => ipcRenderer.invoke('desk:virtual-snapshot-save', instanceId, name),
    loadSnapshot: (instanceId, name) => ipcRenderer.invoke('desk:virtual-snapshot-load', instanceId, name),
    getGpuState: () => ipcRenderer.invoke('desk:virtual-gpu-state'),
    setGpuPreferences: patch => ipcRenderer.invoke('desk:virtual-gpu-set', patch),
    getGpuTelemetry: () => ipcRenderer.invoke('desk:virtual-gpu-telemetry'),
    status: instanceId => ipcRenderer.invoke('desk:virtual-status', instanceId),
    install: (instanceId, apkPath) => ipcRenderer.invoke('desk:virtual-install', instanceId, apkPath),
    frameStart: (instanceId, formatOptions) => ipcRenderer.invoke('desk:virtual-frame-start', instanceId, formatOptions),
    frameStop: instanceId => ipcRenderer.invoke('desk:virtual-frame-stop', instanceId),
    h264Start: (instanceId, options) => ipcRenderer.invoke('desk:virtual-h264-start', instanceId, options),
    h264Stop: instanceId => ipcRenderer.invoke('desk:virtual-h264-stop', instanceId),
    onH264Packet: callback => {
      if (typeof callback !== 'function') {
        throw new TypeError('onH264Packet requires a callback function.');
      }
      const listener = (_event, packet) => callback(packet);
      ipcRenderer.on('desk:virtual-h264-packet', listener);
      return () => ipcRenderer.removeListener('desk:virtual-h264-packet', listener);
    },
    onH264Status: callback => {
      if (typeof callback !== 'function') {
        throw new TypeError('onH264Status requires a callback function.');
      }
      const listener = (_event, status) => callback(status);
      ipcRenderer.on('desk:virtual-h264-status', listener);
      return () => ipcRenderer.removeListener('desk:virtual-h264-status', listener);
    },
    audioStart: (instanceId, options) => ipcRenderer.invoke('desk:virtual-audio-start', instanceId, options),
    audioStop: instanceId => ipcRenderer.invoke('desk:virtual-audio-stop', instanceId),
    onAudioPacket: callback => {
      if (typeof callback !== 'function') {
        throw new TypeError('onAudioPacket requires a callback function.');
      }
      const listener = (_event, packet) => callback(packet);
      ipcRenderer.on('desk:virtual-audio-packet', listener);
      return () => ipcRenderer.removeListener('desk:virtual-audio-packet', listener);
    },
    onAudioStatus: callback => {
      if (typeof callback !== 'function') {
        throw new TypeError('onAudioStatus requires a callback function.');
      }
      const listener = (_event, status) => callback(status);
      ipcRenderer.on('desk:virtual-audio-status', listener);
      return () => ipcRenderer.removeListener('desk:virtual-audio-status', listener);
    },
    getLatestFrame: instanceId => ipcRenderer.invoke('desk:virtual-frame', instanceId),
    onFramePacket: callback => {
      if (typeof callback !== 'function') {
        throw new TypeError('onFramePacket requires a callback function.');
      }
      const listener = (_event, packet) => callback(packet);
      ipcRenderer.on('desk:virtual-frame-packet', listener);
      return () => ipcRenderer.removeListener('desk:virtual-frame-packet', listener);
    },
    touchDown: (instanceId, pointerId, x, y) =>
      ipcRenderer.invoke('desk:virtual-touch-down', instanceId, pointerId, x, y),
    touchMove: (instanceId, pointerId, x, y) =>
      ipcRenderer.invoke('desk:virtual-touch-move', instanceId, pointerId, x, y),
    touchUp: (instanceId, pointerId, x, y) =>
      ipcRenderer.invoke('desk:virtual-touch-up', instanceId, pointerId, x, y),
    touchTap: (instanceId, pointerId, x, y) =>
      ipcRenderer.invoke('desk:virtual-touch-tap', instanceId, pointerId, x, y),
    touchSwipe: (instanceId, x1, y1, x2, y2, durationMs) =>
      ipcRenderer.invoke('desk:virtual-touch-swipe', instanceId, x1, y1, x2, y2, durationMs),
    touchReleaseAll: instanceId =>
      ipcRenderer.invoke('desk:virtual-touch-release-all', instanceId),
    keyEvent: (instanceId, action, keycode, key) =>
      ipcRenderer.invoke('desk:virtual-key-event', instanceId, action, keycode, key),
    keyText: (instanceId, text) =>
      ipcRenderer.invoke('desk:virtual-key-text', instanceId, text),
    bootStatus: instanceId =>
      ipcRenderer.invoke('desk:virtual-boot-status', instanceId),
    listApps: (instanceId, options) =>
      ipcRenderer.invoke('desk:virtual-list-apps', instanceId, options),
    launchApp: (instanceId, packageName) =>
      ipcRenderer.invoke('desk:virtual-launch-app', instanceId, packageName),
    openPlayStore: instanceId =>
      ipcRenderer.invoke('desk:virtual-open-playstore', instanceId)
  },

  // SAFE EXTERNAL URL NAVIGATION (HTTPS ONLY) & AUTH DEEP-LINK CALLBACK
  openExternal: url => ipcRenderer.invoke('desk:open-external', url),
  getAppTimer: () => ipcRenderer.invoke('desk:get-app-timer'),
  setAppTimerLimit: limitSeconds => ipcRenderer.invoke('desk:set-app-timer-limit', limitSeconds),
  onAppTimerTick: callback => {
    if (typeof callback !== 'function') {
      throw new TypeError('onAppTimerTick requires a callback function.');
    }
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('desk:app-timer-tick', listener);
    return () => ipcRenderer.removeListener('desk:app-timer-tick', listener);
  },
  onAppTimerExpired: callback => {
    if (typeof callback !== 'function') {
      throw new TypeError('onAppTimerExpired requires a callback function.');
    }
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('desk:app-timer-expired', listener);
    return () => ipcRenderer.removeListener('desk:app-timer-expired', listener);
  },
  consumePendingAuthCallback: () => ipcRenderer.invoke('desk:consume-auth-callback'),
  onAuthCallback: callback => {
    if (typeof callback !== 'function') {
      throw new TypeError('onAuthCallback requires a callback function.');
    }
    const listener = (_event, url) => callback(url);
    ipcRenderer.on('desk:auth-callback', listener);
    return () => ipcRenderer.removeListener('desk:auth-callback', listener);
  },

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
