
const { app, BrowserWindow, ipcMain, dialog, shell, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');

const {
  findSdk,
  toolPaths,
  listInstalledSystemImages,
  run,
  parseAvdList,
  parseDevices
} = require('./android-tools.cjs');
const { BuiltInSdkService } = require('./sdk-service.cjs');
const { DEVICE_TYPES, buildDualDeviceSnapshot } = require('./dual-device.cjs');
const { DisplayEngine } = require('./display-engine.cjs');
const { GpuSelectionEngine } = require('./gpu-engine.cjs');
const {
  KeymapStore,
  AdbTouchSessionManager
} = require('./keymap-engine.cjs');
const { ScrcpyStreamManager, buildScrcpyLaunchArgs } = require('./scrcpy-stream.cjs');
const { AppSessionTimer, DEFAULT_APP_SESSION_LIMIT_SECONDS, EXTENDED_APP_SESSION_LIMIT_SECONDS } = require('./session-timer.cjs');
const { LocalUserStore } = require('./userStore.cjs');
const { VirtualEngineManager } = require('./virtual-engine/manager.cjs');
const { registerVirtualEngineIpc } = require('./virtual-engine/ipc.cjs');
const {
  EMULATOR_PROFILES,
  getEmulatorProfileArgs,
  getHostMetrics,
  getEmulatorCompatibility,
  parseMeminfo,
  parseLoadAvg,
  parseDisplayRefresh,
  parseBatteryMetrics,
  parseOpenglVersion
} = require('./performance.cjs');

let pendingDeepLinkUrl = null;
let rendererReady = false;

function isValidAuthDeepLink(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'emudesk:' && parsed.hostname === 'auth';
  } catch {
    return false;
  }
}

function extractAuthDeepLink(argv = []) {
  if (!Array.isArray(argv)) return null;
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.startsWith('emudesk://') && isValidAuthDeepLink(arg)) {
      return arg.trim();
    }
  }
  return null;
}

function forwardAuthDeepLink(rawUrl) {
  if (!isValidAuthDeepLink(rawUrl)) return false;
  const clean = rawUrl.trim();
  if (win && !win.isDestroyed() && rendererReady) {
    win.webContents.send('desk:auth-callback', clean);
    pendingDeepLinkUrl = null;
    return true;
  }
  pendingDeepLinkUrl = clean;
  return true;
}

// Register emudesk:// protocol (dev + packaged Windows)
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('emudesk', process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient('emudesk');
}

const initialDeepLink = extractAuthDeepLink(process.argv);
if (initialDeepLink) pendingDeepLinkUrl = initialDeepLink;

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const deepLink = extractAuthDeepLink(commandLine);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
    if (deepLink) {
      forwardAuthDeepLink(deepLink);
    }
  });
}

app.on('open-url', (event, rawUrl) => {
  event.preventDefault();
  forwardAuthDeepLink(rawUrl);
});

let win;
let sdkPath;
let tools;
let keymapStore;
let userStore;
let virtualEngineManager;
let activeDeviceTargetType = DEVICE_TYPES.PHYSICAL;
let sdkService;
let sdkInitPromise = null;
let displayEngine;
let gpuEngine;
let appSessionTimer;

function getGpuEngine() {
  if (!gpuEngine) {
    gpuEngine = new GpuSelectionEngine({
      prefsFile: path.join(app.getPath('userData'), 'gpu-preferences.json')
    });
  }
  return gpuEngine;
}

function getDisplayEngine() {
  if (!displayEngine) {
    displayEngine = new DisplayEngine({
      prefsFile: path.join(app.getPath('userData'), 'display-preferences.json'),
      screen,
      getWindow: () => win,
      onDisplayChanged: info => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('desk:display-changed', info);
        }
      }
    });
  }
  return displayEngine;
}

function resolveBundledToolsDir() {
  if (app.isPackaged && process.resourcesPath) {
    const packaged = path.join(process.resourcesPath, 'tools');
    if (fs.existsSync(packaged)) return packaged;
  }
  return path.join(__dirname, '..', 'resources');
}

function getSdkService() {
  if (!sdkService) {
    sdkService = new BuiltInSdkService({
      bundledToolsDir: resolveBundledToolsDir(),
      managedRootDir: path.join(app.getPath('userData'), 'built-in-sdk'),
      env: process.env,
      platform: process.platform,
      home: os.homedir(),
      runFn: run,
      log
    });
  }
  return sdkService;
}

function runWithSdkEnv(file, args = [], options = {}) {
  const childEnv = getSdkService().getResolvedPaths().childEnv;
  return run(file, args, { env: childEnv, ...options });
}

async function ensureSdkInitialized({ verifyChecksums = false, initAdb = false } = {}) {
  const service = getSdkService();
  if (!service.initialized) {
    if (!sdkInitPromise) {
      sdkInitPromise = service.initialize({ initAdb, verifyChecksums })
        .finally(() => { sdkInitPromise = null; });
    }
    await sdkInitPromise;
  }
  const resolved = service.getResolvedPaths();
  sdkPath = resolved.sdkPath;
  tools = resolved.tools;
  return service;
}

const emulatorProcesses = new Map();
const scrcpyProcesses = new Map();
const touchSessions = new AdbTouchSessionManager(() => requireTool('adb'), log);
const streamManager = new ScrcpyStreamManager(() => requireTool('adb'), findScrcpy, runWithSdkEnv, log);

function getKeymapStore() {
  if (!keymapStore) {
    keymapStore = new KeymapStore(path.join(app.getPath('userData'), 'keymap-profiles.json'));
  }
  return keymapStore;
}

function getUserStore() {
  if (!userStore) {
    userStore = new LocalUserStore(path.join(app.getPath('userData'), 'users.json'));
  }
  return userStore;
}

function getVirtualEngineManager() {
  if (!virtualEngineManager) {
    virtualEngineManager = new VirtualEngineManager({
      rootDir: path.join(app.getPath('userData'), 'virtual-android'),
      getToolPath: name => {
        try {
          return requireTool(name);
        } catch {
          return null;
        }
      },
      getChildEnv: () => getSdkService().getResolvedPaths().childEnv,
      gpuEngine: getGpuEngine(),
      runFn: runWithSdkEnv,
      emitFramePacket: packet => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('desk:virtual-frame-packet', packet);
        }
      },
      emitH264Packet: packet => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('desk:virtual-h264-packet', packet);
        }
      },
      emitH264Status: status => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('desk:virtual-h264-status', status);
        }
      },
      emitAudioPacket: packet => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('desk:virtual-audio-packet', packet);
        }
      },
      emitAudioStatus: status => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('desk:virtual-audio-status', status);
        }
      },
      log
    });
  }
  return virtualEngineManager;
}

function findScrcpy() {
  const builtInScrcpy = getSdkService().getToolPath('scrcpy');
  if (builtInScrcpy && fs.existsSync(builtInScrcpy)) {
    return builtInScrcpy;
  }

  const candidates = [];
  const executable = process.platform === 'win32' ? 'scrcpy.exe' : 'scrcpy';

  for (const folder of (process.env.PATH || '').split(path.delimiter)) {
    if (folder) candidates.push(path.join(folder, executable));
  }

  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', executable));
  }

  if (process.env.ProgramFiles) {
    candidates.push(path.join(process.env.ProgramFiles, 'scrcpy', executable));
  }

  const found = candidates.find(candidate => {
    try { return fs.existsSync(candidate) && fs.statSync(candidate).isFile(); }
    catch { return false; }
  });

  if (!found) {
    throw new Error('Built-in scrcpy was not found. Use Android SDK Center -> Repair SDK to restore it cleanly.');
  }

  return found;
}

function stopScrcpyProcess(serial) {
  const child = scrcpyProcesses.get(serial);
  if (!child || child.exitCode !== null || child.killed) {
    scrcpyProcesses.delete(serial);
    return false;
  }
  child.kill();
  scrcpyProcesses.delete(serial);
  log(`Closed scrcpy window for ${serial}`);
  return true;
}

function log(message, level = 'info') {
  win?.webContents.send('desk:log', {
    message,
    level,
    time: new Date().toLocaleTimeString()
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    show: true,
    autoHideMenuBar: true,
    backgroundColor: '#090b10',
    title: 'EmuDesk',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setMenuBarVisibility(false);

  // Prevent untrusted popups or navigation away from the EmuDesk app shell
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(String(url || '').trim());
      if (parsed.protocol === 'https:' && parsed.hostname) {
        shell.openExternal(parsed.toString()).catch(() => {});
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, targetUrl) => {
    const devOrigin = process.env.VITE_DEV_SERVER_URL
      ? new URL(process.env.VITE_DEV_SERVER_URL).origin
      : null;
    try {
      const parsed = new URL(targetUrl);
      if (devOrigin && parsed.origin === devOrigin) return;
      if (!devOrigin && parsed.protocol === 'file:') return;
    } catch {
      // block malformed navigation
    }
    event.preventDefault();
  });

  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });

  win.webContents.on('did-finish-load', () => {
    rendererReady = true;
    if (pendingDeepLinkUrl) {
      const queued = pendingDeepLinkUrl;
      pendingDeepLinkUrl = null;
      win.webContents.send('desk:auth-callback', queued);
    }
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function requireTool(name) {
  const resolved = getSdkService().getResolvedPaths();
  tools = resolved.tools;
  sdkPath = resolved.sdkPath;
  const value = tools?.[name];

  if (!value || !fs.existsSync(value)) {
    const hint = name === 'emulator' || name === 'avdmanager' || name === 'sdkmanager'
      ? `Open Android SDK Center -> Install Optional Emulator SDK to enable ${name}.`
      : 'Open Android SDK Center -> Repair SDK to restore built-in tools.';
    throw new Error(
      `Built-in ${name} was not found. ${hint}`
    );
  }

  return value;
}

async function refresh() {
  const service = await ensureSdkInitialized();
  const sdkStatus = await service.getStatus({ verifyChecksums: false });
  const resolved = service.getResolvedPaths();
  sdkPath = resolved.sdkPath;
  tools = resolved.tools;

  const adbAvailable = Boolean(tools?.adb && fs.existsSync(tools.adb));
  if (!sdkPath || !adbAvailable) {
    return {
      ready: false,
      sdkPath: sdkPath || null,
      avds: [],
      devices: [],
      sdkStatus,
      message: sdkStatus.recoveryHint || 'Built-in Android SDK requires repair.'
    };
  }

  let avds = [];
  let devices = [];

  if (tools?.emulator && fs.existsSync(tools.emulator)) {
    try {
      const result = await runWithSdkEnv(tools.emulator, ['-list-avds']);
      avds = parseAvdList(result.stdout);
    } catch (error) {
      log(error.message, 'warning');
    }
  }

  try {
    const result = await runWithSdkEnv(requireTool('adb'), ['devices', '-l']);
    const virt = getVirtualEngineManager();
    devices = parseDevices(result.stdout).filter(d => !virt.isVirtualSerial(d.serial));
  } catch (error) {
    log(error.message, 'warning');
  }

  return {
    ready: true,
    sdkPath,
    avds,
    devices,
    sdkStatus,
    message: sdkStatus.statusLabel || 'Built-in Android SDK — Ready'
  };
}

function validAvd(name) {
  if (typeof name !== 'string' || !/^[\w.-]{1,80}$/.test(name)) {
    throw new Error('Invalid AVD name.');
  }

  return name;
}

function validSerial(serial) {
  if (typeof serial !== 'string' || !/^[\w.-]{1,100}$/.test(serial)) {
    throw new Error('Invalid device serial.');
  }

  return serial;
}

function validCoordinate(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > 100000) {
    throw new Error(`Invalid ${name} coordinate.`);
  }

  return value;
}

// Validate text before sending it to Android.
function validText(value) {
  if (typeof value !== 'string') {
    throw new Error('Text input must be a string.');
  }

  if (value.length > 1000) {
    throw new Error('Text input is limited to 1000 characters.');
  }

  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) {
    throw new Error('Text contains unsupported control characters.');
  }

  return value;
}

// Supported Android keyboard keys.
const ANDROID_KEYS = {
  ENTER: 66,
  BACKSPACE: 67,
  DELETE: 112,
  ESCAPE: 4,
  TAB: 61,
  SPACE: 62,

  UP: 19,
  DOWN: 20,
  LEFT: 21,
  RIGHT: 22,

  HOME: 3,
  MENU: 82
};

function validKey(value) {
  if (typeof value !== 'string') {
    throw new Error('Invalid keyboard key.');
  }

  const key = value.toUpperCase();

  if (key === 'CTRL+A' || key === 'CTRL_A') {
    return 'CTRL+A';
  }

  if (!Object.prototype.hasOwnProperty.call(ANDROID_KEYS, key)) {
    throw new Error(`Unsupported keyboard key: ${key}`);
  }

  return key;
}

// Capture one Android screen frame through ADB.
function captureFrame(serial) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      requireTool('adb'),
      ['-s', serial, 'exec-out', 'screencap', '-p'],
      { windowsHide: true }
    );

    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    function fail(error) {
      if (settled) return;

      settled = true;
      child.kill();
      reject(error);
    }

    child.stdout.on('data', chunk => {
      totalBytes += chunk.length;

      if (totalBytes > 12 * 1024 * 1024) {
        fail(new Error('Screen frame exceeded the size limit.'));
        return;
      }

      chunks.push(chunk);
    });

    child.stderr.on('data', () => {});

    child.on('error', fail);

    child.on('close', code => {
      if (settled) return;

      if (code !== 0 || totalBytes === 0) {
        fail(
          new Error(
            'Could not capture Android screen. Check ADB connection.'
          )
        );
        return;
      }

      settled = true;

      resolve({
        serial,
        mimeType: 'image/png',
        data: Buffer.concat(chunks).toString('base64')
      });
    });
  });
}

// ==========================================
// BASIC IPC HANDLERS
// ==========================================

ipcMain.handle('desk:status', refresh);
ipcMain.handle('desk:refresh', refresh);

// ==========================================
// DEVICE INFORMATION
// ==========================================

function parseGetprop(output, property) {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = output.match(new RegExp(`\\[${escaped}\\]: \\[(.*?)\\]`));
  return match?.[1] || '';
}

function parseResolution(output) {
  const override = output.match(/Override size:\s*(\d+x\d+)/i);
  const physical = output.match(/Physical size:\s*(\d+x\d+)/i);
  const any = output.match(/(\d+x\d+)/);
  return override?.[1] || physical?.[1] || any?.[1] || 'Unknown';
}

function parseDensity(output) {
  const override = output.match(/Override density:\s*(\d+)/i);
  const physical = output.match(/Physical density:\s*(\d+)/i);
  const any = output.match(/(\d+)/);
  const value = override?.[1] || physical?.[1] || any?.[1];
  return value ? `${value} dpi` : 'Unknown';
}

function parseBatteryStatus(code) {
  const statuses = {
    '1': 'Unknown',
    '2': 'Charging',
    '3': 'Discharging',
    '4': 'Not charging',
    '5': 'Full'
  };
  return statuses[code] || 'Unknown';
}

// ==========================================
// INSTALLED APP MANAGEMENT
// ==========================================

function validPackageName(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(value)) {
    throw new Error('Invalid Android package name.');
  }
  return value;
}

function findAapt() {
  const resolved = getSdkService().getToolPath('aapt');
  if (resolved && fs.existsSync(resolved)) return resolved;
  return null;
}

function parseAaptApplicationLabel(output) {
  // Prefer the APK's default application label; accept a localized label if
  // the APK does not expose an unqualified label.
  const matches = [...output.matchAll(/^application-label(?:-[^:]+)?:'((?:\\.|[^'])*)'\s*$/gm)];
  if (!matches.length) return '';
  const raw = matches[0][1];
  return raw
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, '\\')
    .replace(/\\n/g, '\n')
    .trim();
}

async function readInstalledAppLabel(adb, aapt, serial, packageName, tempDir) {
  if (!aapt) return '';

  try {
    const paths = await run(adb, ['-s', serial, 'shell', 'pm', 'path', packageName]);
    const remoteApk = paths.stdout
      .split(/\r?\n/)
      .map(line => line.trim().replace(/^package:/, ''))
      .find(value => value.endsWith('/base.apk'))
      || paths.stdout.split(/\r?\n/).map(line => line.trim().replace(/^package:/, '')).find(Boolean);

    if (!remoteApk) return '';

    const safeName = packageName.replace(/[^A-Za-z0-9_.-]/g, '_');
    const localApk = path.join(tempDir, `${safeName}.apk`);
    await run(adb, ['-s', serial, 'pull', remoteApk, localApk]);
    const badging = await run(aapt, ['dump', 'badging', localApk]);
    return parseAaptApplicationLabel(badging.stdout);
  } catch (error) {
    return ''; // Some split/resource-heavy APKs cannot be parsed by aapt; use package ID fallback.
  }
}

ipcMain.handle('desk:list-apps', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  const adb = requireTool('adb');
  const state = await run(adb, ['-s', serial, 'get-state']);
  if (state.stdout.trim() !== 'device') {
    throw new Error(`Device ${serial} is not ready. Check its ADB connection.`);
  }

  // -3 lists user-installed apps; system packages are intentionally excluded.
  const result = await run(adb, ['-s', serial, 'shell', 'pm', 'list', 'packages', '-3']);
  const packages = [...new Set(result.stdout
    .split(/\r?\n/)
    .map(line => line.trim().replace(/^package:/, ''))
    .filter(line => /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(line)))];

  const aapt = findAapt();
  const tempDir = fs.mkdtempSync(path.join(app.getPath('temp'), 'android-desk-app-labels-'));
  let apps = [];

  try {
    const sorted = packages.sort((a, b) => a.localeCompare(b));
    // Limit concurrent APK pulls/parsing to keep ADB responsive.
    const results = await Promise.all(sorted.map(async (packageName, index) => {
      // Stagger in small batches to avoid saturating the USB ADB connection.
      if (index && index % 3 === 0) await new Promise(resolve => setTimeout(resolve, 80));
      const name = await readInstalledAppLabel(adb, aapt, serial, packageName, tempDir);
      return { packageName, name: name || packageName };
    }));
    apps = results;
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* best-effort cleanup */ }
  }

  if (!aapt) {
    log('Android SDK Build-Tools aapt was not found; showing package IDs instead of guessed app names.', 'warning');
  }
  log(`Loaded ${apps.length} user-installed apps from ${serial}`);
  return { serial, apps, count: apps.length };
});

ipcMain.handle('desk:launch-app', async (_event, rawSerial, rawPackage) => {
  const serial = validSerial(rawSerial);
  const packageName = validPackageName(rawPackage);
  const adb = requireTool('adb');
  const state = await run(adb, ['-s', serial, 'get-state']);
  if (state.stdout.trim() !== 'device') {
    throw new Error(`Device ${serial} is not ready.`);
  }

  await run(adb, ['-s', serial, 'shell', 'monkey', '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1']);
  log(`Launched ${packageName} on ${serial}`);
  return { launched: true, packageName };
});

ipcMain.handle('desk:uninstall-app', async (_event, rawSerial, rawPackage) => {
  const serial = validSerial(rawSerial);
  const packageName = validPackageName(rawPackage);
  const adb = requireTool('adb');
  const state = await run(adb, ['-s', serial, 'get-state']);
  if (state.stdout.trim() !== 'device') {
    throw new Error(`Device ${serial} is not ready.`);
  }

  const result = await run(adb, ['-s', serial, 'uninstall', packageName]);
  if (!/success/i.test(result.stdout)) {
    throw new Error(result.stderr || result.stdout || `Could not uninstall ${packageName}.`);
  }
  log(`Uninstalled ${packageName} from ${serial}`);
  return { uninstalled: true, packageName };
});

ipcMain.handle('desk:device-info', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  const adb = requireTool('adb');

  const state = await run(adb, ['-s', serial, 'get-state']);
  if (state.stdout.trim() !== 'device') {
    throw new Error(`Device ${serial} is not ready. Check its ADB connection.`);
  }

  const [properties, size, density, battery] = await Promise.all([
    run(adb, ['-s', serial, 'shell', 'getprop']),
    run(adb, ['-s', serial, 'shell', 'wm', 'size']),
    run(adb, ['-s', serial, 'shell', 'wm', 'density']),
    run(adb, ['-s', serial, 'shell', 'dumpsys', 'battery'])
  ]);

  const props = properties.stdout;
  const batteryOutput = battery.stdout;
  const level = batteryOutput.match(/level:\s*(\d+)/i)?.[1];
  const status = batteryOutput.match(/status:\s*(\d+)/i)?.[1];
  const temperature = batteryOutput.match(/temperature:\s*(\d+)/i)?.[1];

  const connectionType = serial.startsWith('emulator-')
    ? 'Emulator'
    : serial.includes(':')
      ? 'Wi-Fi'
      : 'USB';

  const info = {
    serial,
    connectionType,
    manufacturer: parseGetprop(props, 'ro.product.manufacturer') || 'Unknown',
    brand: parseGetprop(props, 'ro.product.brand') || 'Unknown',
    model: parseGetprop(props, 'ro.product.model') || 'Unknown',
    androidVersion: parseGetprop(props, 'ro.build.version.release') || 'Unknown',
    apiLevel: parseGetprop(props, 'ro.build.version.sdk') || 'Unknown',
    buildId: parseGetprop(props, 'ro.build.display.id') || 'Unknown',
    resolution: parseResolution(size.stdout),
    density: parseDensity(density.stdout),
    batteryLevel: level !== undefined ? `${level}%` : 'Not reported',
    batteryStatus: parseBatteryStatus(status),
    batteryTemperature: temperature !== undefined
      ? `${(Number(temperature) / 10).toFixed(1)} °C`
      : 'Not reported'
  };

  log(`Loaded device information for ${serial}`);
  return info;
});

// ==========================================
// EMULATOR MANAGEMENT
// ==========================================

ipcMain.handle('desk:start-emulator', async (_event, rawName, profileId = 'balanced') => {
  const name = validAvd(rawName);
  const file = requireTool('emulator');

  const existing = emulatorProcesses.get(name);

  if (existing && !existing.killed) {
    throw new Error(`${name} is already starting.`);
  }

  const extraArgs = getEmulatorProfileArgs(profileId);
  const child = spawn(file, ['-avd', name, ...extraArgs], {
    windowsHide: true,
    detached: false,
    stdio: 'ignore',
    env: getSdkService().getResolvedPaths().childEnv
  });

  emulatorProcesses.set(name, child);
  child.on('exit', () => emulatorProcesses.delete(name));

  log(`Launching Android virtual device: ${name} (${profileId})`);

  return {
    started: true,
    name,
    profileId,
    pid: child.pid
  };
});

ipcMain.handle('desk:list-system-images', async () => {
  const service = await ensureSdkInitialized();
  const status = await service.getStatus({ verifyChecksums: false });
  return { images: status.systemImages || [] };
});

ipcMain.handle('desk:create-avd', async (_event, rawName, rawSystemImage, rawDevice = 'pixel_7') => {
  const name = validAvd(rawName);
  if (typeof rawSystemImage !== 'string' || !/^system-images;[\w.-]+;[\w.-]+;[\w.-]+$/.test(rawSystemImage)) {
    throw new Error('Invalid system image package identifier.');
  }
  const device = typeof rawDevice === 'string' && /^[\w.-]{1,40}$/.test(rawDevice) ? rawDevice : 'pixel_7';
  const avdmanager = requireTool('avdmanager');
  const childEnv = getSdkService().getResolvedPaths().childEnv;

  await new Promise((resolve, reject) => {
    const useCmd = process.platform === 'win32' && /\.(bat|cmd)$/i.test(avdmanager);
    const cmd = useCmd ? 'cmd.exe' : avdmanager;
    const args = useCmd
      ? ['/d', '/s', '/c', avdmanager, 'create', 'avd', '--force', '-n', name, '-k', rawSystemImage, '-d', device]
      : ['create', 'avd', '--force', '-n', name, '-k', rawSystemImage, '-d', device];
    const child = spawn(cmd, args, { windowsHide: true, env: childEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', d => { stderr += d.toString(); });
    child.on('error', reject);
    child.stdin.write('no\n');
    child.stdin.end();
    child.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `avdmanager exited with code ${code}`));
    });
  });

  log(`Created virtual device: ${name}`);
  return { created: true, name };
});

ipcMain.handle('desk:delete-avd', async (_event, rawName) => {
  const name = validAvd(rawName);
  const avdmanager = requireTool('avdmanager');
  const useCmd = process.platform === 'win32' && /\.(bat|cmd)$/i.test(avdmanager);
  if (useCmd) {
    await runWithSdkEnv('cmd.exe', ['/d', '/s', '/c', avdmanager, 'delete', 'avd', '-n', name]);
  } else {
    await runWithSdkEnv(avdmanager, ['delete', 'avd', '-n', name]);
  }
  log(`Deleted virtual device: ${name}`);
  return { deleted: true, name };
});

ipcMain.handle('desk:performance-telemetry', async (_event, rawSerial) => {
  const host = getHostMetrics();
  const emulatorProfiles = Object.values(EMULATOR_PROFILES).map(({ id, label, description }) => ({
    id,
    label,
    description
  }));

  if (!rawSerial) {
    return { host, device: null, emulatorProfiles };
  }

  const serial = validSerial(rawSerial);
  const adb = requireTool('adb');
  const state = await run(adb, ['-s', serial, 'get-state']);
  if (state.stdout.trim() !== 'device') {
    throw new Error(`Device ${serial} is not ready.`);
  }

  const [memRaw, loadRaw, nprocRaw, displayRaw, batteryRaw, abiRaw, glRaw] = await Promise.all([
    run(adb, ['-s', serial, 'shell', 'head -n 5 /proc/meminfo']),
    run(adb, ['-s', serial, 'shell', 'cat /proc/loadavg']),
    run(adb, ['-s', serial, 'shell', 'nproc']),
    run(adb, ['-s', serial, 'shell', 'dumpsys display']).catch(() => ({ stdout: '' })),
    run(adb, ['-s', serial, 'shell', 'dumpsys battery']).catch(() => ({ stdout: '' })),
    run(adb, ['-s', serial, 'shell', 'getprop ro.product.cpu.abi']).catch(() => ({ stdout: '' })),
    run(adb, ['-s', serial, 'shell', 'getprop ro.opengles.version']).catch(() => ({ stdout: '' }))
  ]);

  const mem = parseMeminfo(memRaw.stdout);
  const loadAvg = parseLoadAvg(loadRaw.stdout);
  const display = parseDisplayRefresh(displayRaw.stdout);
  const battery = parseBatteryMetrics(batteryRaw.stdout);
  const cpuCores = Number(nprocRaw.stdout.trim()) || null;

  return {
    host,
    emulatorProfiles,
    device: {
      serial,
      ...mem,
      cpuCores,
      abi: abiRaw.stdout.trim() || 'Unknown',
      loadAvg,
      ...display,
      ...battery,
      openglVersion: parseOpenglVersion(glRaw.stdout.trim())
    }
  };
});

ipcMain.handle('desk:stop-emulator', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  await streamManager.stop(serial).catch(() => {});
  touchSessions.stopSession(serial);
  stopScrcpyProcess(serial);

  await run(requireTool('adb'), [
    '-s', serial,
    'emu', 'kill'
  ]);

  log(`Sent shutdown request to ${serial}`);

  return { stopped: true };
});

// ==========================================
// SCRCPY WINDOW MANAGEMENT
// ==========================================

ipcMain.handle('desk:start-scrcpy', async (_event, rawSerial, rawOptions = {}) => {
  const serial = validSerial(rawSerial);
  const current = scrcpyProcesses.get(serial);

  if (current && current.exitCode === null && !current.killed) {
    return { started: true, alreadyRunning: true, pid: current.pid };
  }

  const state = await run(requireTool('adb'), ['-s', serial, 'get-state']);
  if (state.stdout.trim() !== 'device') {
    throw new Error(`Device ${serial} is not ready. Check its ADB connection.`);
  }

  const scrcpyArgs = buildScrcpyLaunchArgs(serial, rawOptions);
  const executable = findScrcpy();
  const child = spawn(executable, scrcpyArgs, {
    windowsHide: false,
    detached: false,
    stdio: 'ignore',
    env: getSdkService().getResolvedPaths().childEnv
  });

  await new Promise((resolve, reject) => {
    const onError = error => {
      scrcpyProcesses.delete(serial);
      reject(new Error(`Could not start scrcpy: ${error.message}`));
    };
    child.once('error', onError);
    child.once('spawn', () => {
      child.removeListener('error', onError);
      scrcpyProcesses.set(serial, child);
      resolve();
    });
  });

  child.on('error', error => log(`scrcpy error for ${serial}: ${error.message}`, 'warning'));
  child.on('exit', (code, signal) => {
    if (scrcpyProcesses.get(serial) === child) scrcpyProcesses.delete(serial);
    log(`scrcpy closed for ${serial} (code ${code ?? 'n/a'}, signal ${signal ?? 'none'})`);
  });

  log(`Started scrcpy for ${serial}`);
  return { started: true, pid: child.pid };
});

ipcMain.handle('desk:stop-scrcpy', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  const stopped = stopScrcpyProcess(serial);
  return { stopped };
});

// ==========================================
// APK INSTALLATION
// ==========================================

ipcMain.handle('desk:install-apk', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);

  const choice = await dialog.showOpenDialog(win, {
    title: 'Choose APK',
    properties: ['openFile'],
    filters: [
      { name: 'Android packages', extensions: ['apk'] }
    ]
  });

  if (choice.canceled || !choice.filePaths[0]) {
    return { canceled: true };
  }

  const apk = choice.filePaths[0];

  const result = await run(
    requireTool('adb'),
    ['-s', serial, 'install', '-r', apk]
  );

  log(`APK installed on ${serial}: ${path.basename(apk)}`);

  return {
    installed: true,
    output: result.stdout
  };
});

// ==========================================
// DEVICE FILE TRANSFER & POWER CONTROLS
// ==========================================

ipcMain.handle('desk:push-file', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  const choice = await dialog.showOpenDialog(win, {
    title: 'Choose file to send to Android', properties: ['openFile']
  });
  if (choice.canceled || !choice.filePaths[0]) return { canceled: true };
  const localFile = choice.filePaths[0];
  const remoteFile = `/sdcard/Download/${path.basename(localFile)}`;
  await run(requireTool('adb'), ['-s', serial, 'push', localFile, remoteFile]);
  log(`Sent ${path.basename(localFile)} to ${remoteFile}`);
  return { transferred: true, path: remoteFile };
});

ipcMain.handle('desk:pull-file', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  const choice = await dialog.showOpenDialog(win, {
    title: 'Choose a folder to save Android Downloads',
    properties: ['openDirectory', 'createDirectory']
  });
  if (choice.canceled || !choice.filePaths[0]) return { canceled: true };
  const localFolder = path.join(choice.filePaths[0], 'Android-Downloads');
  fs.mkdirSync(localFolder, { recursive: true });
  await run(requireTool('adb'), ['-s', serial, 'pull', '/sdcard/Download/.', localFolder]);
  log(`Received Android Downloads folder from ${serial}`);
  return { transferred: true, path: localFolder };
});

ipcMain.handle('desk:reboot-device', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  await run(requireTool('adb'), ['-s', serial, 'reboot']);
  log(`Reboot requested for ${serial}`);
  return { rebooting: true };
});

ipcMain.handle('desk:shutdown-device', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  await run(requireTool('adb'), ['-s', serial, 'reboot', '-p']);
  log(`Shutdown requested for ${serial}`);
  return { shuttingDown: true };
});

// ==========================================
// SCREENSHOT
// ==========================================

ipcMain.handle('desk:screenshot', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);

  const folder = path.join(
    app.getPath('pictures'),
    'AndroidStudioDesk'
  );

  fs.mkdirSync(folder, { recursive: true });

  const file = path.join(
    folder,
    `screen-${serial.replace(/[^\w.-]/g, '_')}-${Date.now()}.png`
  );

  const frame = await captureFrame(serial);

  fs.writeFileSync(
    file,
    Buffer.from(frame.data, 'base64')
  );

  log(`Screenshot saved: ${file}`);

  return {
    saved: true,
    file
  };
});

// ==========================================
// LIVE SCREEN MIRRORING
// ==========================================

ipcMain.handle('desk:mirror-frame', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);

  const frame = await captureFrame(serial);

  return {
    ...frame,
    capturedAt: Date.now()
  };
});

ipcMain.handle('desk:start-stream', async (_event, rawSerial, rawOptions = {}) => {
  const serial = validSerial(rawSerial);
  const state = await run(requireTool('adb'), ['-s', serial, 'get-state']);
  if (state.stdout.trim() !== 'device') {
    throw new Error(`Device ${serial} is not ready. Check its ADB connection.`);
  }

  return streamManager.start(
    serial,
    rawOptions,
    packet => {
      win?.webContents.send('desk:stream-packet', {
        serial,
        isConfig: packet.isConfig,
        isKeyFrame: packet.isKeyFrame,
        codec: packet.codec,
        ptsUs: packet.ptsUs,
        data: packet.data
      });
    },
    reason => {
      win?.webContents.send('desk:stream-closed', { serial, reason });
    },
    audioPkt => {
      win?.webContents.send('desk:audio-packet', {
        serial,
        ptsUs: audioPkt.ptsUs,
        data: audioPkt.data
      });
    }
  );
});

ipcMain.handle('desk:stop-stream', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  const stopped = await streamManager.stop(serial);
  return { stopped };
});

ipcMain.handle('desk:reset-stream-video', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  return { reset: streamManager.resetVideo(serial) };
});

ipcMain.handle('desk:dual-device-status', async (_event, rawContext = {}) => {
  const { net } = require('electron');
  const virt = getVirtualEngineManager();
  const virtualInstances = virt.list();
  return buildDualDeviceSnapshot({
    physicalDevices: Array.isArray(rawContext?.physicalDevices) ? rawContext.physicalDevices : [],
    activePhysicalSerial: typeof rawContext?.activePhysicalSerial === 'string' ? rawContext.activePhysicalSerial : '',
    physicalMirroring: Boolean(rawContext?.physicalMirroring),
    virtualInstances,
    activeVirtualId: typeof rawContext?.activeVirtualId === 'string' ? rawContext.activeVirtualId : '',
    activeTargetType: activeDeviceTargetType,
    internetOnline: typeof net?.isOnline === 'function' ? net.isOnline() : true
  });
});

ipcMain.handle('desk:set-active-device-target', async (_event, rawType) => {
  activeDeviceTargetType =
    rawType === DEVICE_TYPES.VIRTUAL ? DEVICE_TYPES.VIRTUAL : DEVICE_TYPES.PHYSICAL;
  return { activeTargetType: activeDeviceTargetType };
});

ipcMain.handle('desk:get-device-orientation', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  const adb = requireTool('adb');
  const [autoRes, userRes, winRes] = await Promise.all([
    run(adb, ['-s', serial, 'shell', 'settings', 'get', 'system', 'accelerometer_rotation']).catch(() => ({ stdout: '' })),
    run(adb, ['-s', serial, 'shell', 'settings', 'get', 'system', 'user_rotation']).catch(() => ({ stdout: '' })),
    run(adb, ['-s', serial, 'shell', 'dumpsys', 'window', 'displays']).catch(() => ({ stdout: '' }))
  ]);
  const autoRotate = autoRes.stdout.trim() === '1';
  const userRotation = Number.parseInt(userRes.stdout.trim(), 10) || 0;
  const rotMatch = winRes.stdout.match(/mCurrentRotation=ROTATION_(0|90|180|270)/);
  const deg = rotMatch ? Number(rotMatch[1]) : userRotation * 90;
  const orientation = deg === 90 ? 'landscape' : deg === 180 ? 'reverse-portrait' : deg === 270 ? 'reverse-landscape' : 'portrait';
  return { autoRotate, userRotation, rotationDegrees: deg, orientation };
});

ipcMain.handle('desk:set-device-orientation', async (_event, rawSerial, rawMode) => {
  const serial = validSerial(rawSerial);
  const mode = rawMode === 'landscape' || rawMode === 'portrait' ? rawMode : 'auto';
  const adb = requireTool('adb');
  if (mode === 'auto') {
    await run(adb, ['-s', serial, 'shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1']);
    return { mode, autoRotate: true };
  }
  const userRot = mode === 'landscape' ? '1' : '0';
  await run(adb, ['-s', serial, 'shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0']);
  await run(adb, ['-s', serial, 'shell', 'settings', 'put', 'system', 'user_rotation', userRot]);
  return { mode, autoRotate: false, userRotation: Number(userRot) };
});

// ==========================================
// MOUSE CLICK -> ANDROID TAP
// ==========================================

ipcMain.handle(
  'desk:mirror-touch',
  async (_event, rawSerial, rawAction, rawPointerId, rawX, rawY, rawW, rawH) => {
    const serial = validSerial(rawSerial);
    const x = validCoordinate(rawX, 'X');
    const y = validCoordinate(rawY, 'Y');
    const w = validCoordinate(rawW, 'W');
    const h = validCoordinate(rawH, 'H');
    const action = rawAction === 0 || rawAction === 1 || rawAction === 2 ? rawAction : 0;
    const pointerId = Number.isInteger(rawPointerId) ? rawPointerId : 0;

    if (streamManager.hasSession(serial) && streamManager.injectTouch(serial, action, pointerId, x, y, w, h)) {
      return { ok: true, mode: 'scrcpy' };
    }
    return { ok: false };
  }
);

ipcMain.handle(
  'desk:mirror-scroll',
  async (_event, rawSerial, rawX, rawY, rawW, rawH, hScroll, vScroll) => {
    const serial = validSerial(rawSerial);
    const x = validCoordinate(rawX, 'X');
    const y = validCoordinate(rawY, 'Y');
    const w = validCoordinate(rawW, 'W');
    const h = validCoordinate(rawH, 'H');
    if (streamManager.hasSession(serial)) {
      streamManager.injectScroll(serial, x, y, w, h, Number(hScroll) || 0, Number(vScroll) || 0);
      return { ok: true };
    }
    return { ok: false };
  }
);

ipcMain.handle('desk:mirror-back-or-screen-on', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  if (streamManager.hasSession(serial) && streamManager.injectBackOrScreenOn(serial)) {
    return { ok: true, mode: 'scrcpy' };
  }
  await run(requireTool('adb'), ['-s', serial, 'shell', 'input', 'keyevent', '4']);
  return { ok: true, mode: 'adb' };
});

ipcMain.handle('desk:mirror-key-event', async (_event, rawSerial, rawAction, rawKeycode, rawRepeat = 0, rawMeta = 0) => {
  const serial = validSerial(rawSerial);
  const action = rawAction === 1 ? 1 : 0;
  const keycode = Number.isInteger(rawKeycode) ? rawKeycode : 0;
  if (keycode <= 0) throw new Error('Invalid Android keycode.');

  if (streamManager.hasSession(serial) && streamManager.injectKeycode(serial, action, keycode, rawRepeat | 0, rawMeta | 0)) {
    return { ok: true, mode: 'scrcpy' };
  }
  if (action === 0) {
    await run(requireTool('adb'), ['-s', serial, 'shell', 'input', 'keyevent', String(keycode)]);
  }
  return { ok: true, mode: 'adb' };
});

ipcMain.handle(
  'desk:mirror-tap',
  async (_event, rawSerial, rawX, rawY, rawW, rawH) => {
    const serial = validSerial(rawSerial);
    const x = validCoordinate(rawX, 'X');
    const y = validCoordinate(rawY, 'Y');
    const w = Number.isInteger(rawW) && rawW > 0 ? rawW : undefined;
    const h = Number.isInteger(rawH) && rawH > 0 ? rawH : undefined;

    if (streamManager.hasSession(serial) && streamManager.injectTouch(serial, 0, 0, x, y, w, h)) {
      setTimeout(() => streamManager.injectTouch(serial, 1, 0, x, y, w, h), 24);
      return { tapped: true, x, y, mode: 'scrcpy' };
    }

    await run(
      requireTool('adb'),
      [
        '-s', serial,
        'shell', 'input', 'tap',
        String(x),
        String(y)
      ]
    );

    return {
      tapped: true,
      x,
      y
    };
  }
);

// ==========================================
// MOUSE DRAG -> ANDROID SWIPE
// ==========================================

ipcMain.handle(
  'desk:mirror-swipe',
  async (
    _event,
    rawSerial,
    rawStartX,
    rawStartY,
    rawEndX,
    rawEndY,
    rawDuration
  ) => {
    const serial = validSerial(rawSerial);

    const startX = validCoordinate(rawStartX, 'Start X');
    const startY = validCoordinate(rawStartY, 'Start Y');
    const endX = validCoordinate(rawEndX, 'End X');
    const endY = validCoordinate(rawEndY, 'End Y');

    const duration =
      Number.isInteger(rawDuration) &&
      rawDuration >= 100 &&
      rawDuration <= 10000
        ? rawDuration
        : 300;

    if (streamManager.hasSession(serial) && streamManager.injectTouch(serial, 0, 0, startX, startY)) {
      const steps = Math.max(4, Math.min(20, Math.round(duration / 16)));
      const stepMs = Math.max(8, Math.round(duration / steps));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const ix = Math.round(startX + (endX - startX) * t);
        const iy = Math.round(startY + (endY - startY) * t);
        await new Promise(resolve => setTimeout(resolve, stepMs));
        streamManager.injectTouch(serial, 2, 0, ix, iy);
      }
      streamManager.injectTouch(serial, 1, 0, endX, endY);
      return { swiped: true, mode: 'scrcpy' };
    }

    await run(
      requireTool('adb'),
      [
        '-s', serial,
        'shell', 'input', 'swipe',
        String(startX),
        String(startY),
        String(endX),
        String(endY),
        String(duration)
      ]
    );

    return { swiped: true };
  }
);

// ==========================================
// KEYBOARD TEXT -> ANDROID
// ==========================================

ipcMain.handle(
  'desk:mirror-text',
  async (_event, rawSerial, rawText) => {
    const serial = validSerial(rawSerial);
    const text = validText(rawText);

    if (!text.length) {
      return { typed: true, characters: 0 };
    }

    if (streamManager.hasSession(serial) && streamManager.injectText(serial, text)) {
      return { typed: true, characters: text.length, mode: 'scrcpy' };
    }

    // Android input text uses %s to represent spaces.
    const androidText = text.replace(/ /g, '%s');

    await run(
      requireTool('adb'),
      [
        '-s', serial,
        'shell', 'input', 'text',
        androidText
      ]
    );

    log(`Keyboard text sent to ${serial}`);

    return {
      typed: true,
      characters: text.length
    };
  }
);

// ==========================================
// KEYBOARD KEY -> ANDROID KEY EVENT
// ==========================================

ipcMain.handle(
  'desk:mirror-key',
  async (_event, rawSerial, rawKey) => {
    const serial = validSerial(rawSerial);
    const key = validKey(rawKey);

    const adb = requireTool('adb');

    if (key === 'CTRL+A') {
      // Android keycombination: CTRL + A.
      await run(
        adb,
        [
          '-s', serial,
          'shell', 'input', 'keycombination',
          '113', '29'
        ]
      );
    } else {
      const keyCode = ANDROID_KEYS[key];

      await run(
        adb,
        [
          '-s', serial,
          'shell', 'input', 'keyevent',
          String(keyCode)
        ]
      );
    }

    log(`Keyboard key ${key} sent to ${serial}`);

    return {
      sent: true,
      key
    };
  }
);

// ==========================================
// GAME CONTROLS & KEYMAPPING
// ==========================================

ipcMain.handle('desk:keymap-list-profiles', async () => {
  return { profiles: getKeymapStore().load() };
});

ipcMain.handle('desk:keymap-save-profile', async (_event, rawProfile) => {
  const result = getKeymapStore().upsert(rawProfile);
  log(`Saved keymap profile: ${result.profile.name}`);
  return result;
});

ipcMain.handle('desk:keymap-delete-profile', async (_event, rawId) => {
  if (typeof rawId !== 'string' || !/^[\w-]{1,64}$/.test(rawId)) {
    throw new Error('Invalid keymap profile ID.');
  }
  const profiles = getKeymapStore().remove(rawId);
  log('Deleted keymap profile');
  return { profiles };
});

ipcMain.handle('desk:keymap-reset-defaults', async () => {
  const profiles = getKeymapStore().resetDefaults();
  log('Reset keymap profiles to built-in defaults');
  return { profiles };
});

ipcMain.handle('desk:keymap-export-profile', async (_event, rawProfile) => {
  const store = getKeymapStore();
  const { profile } = store.upsert(rawProfile);
  const safeFile = `${profile.name.replace(/[^A-Za-z0-9_.-]+/g, '-').toLowerCase()}.keymap.json`;
  const choice = await dialog.showSaveDialog(win, {
    title: 'Export keymap profile',
    defaultPath: safeFile,
    filters: [{ name: 'Keymap JSON', extensions: ['json'] }]
  });
  if (choice.canceled || !choice.filePath) {
    return { canceled: true };
  }
  fs.writeFileSync(choice.filePath, JSON.stringify(profile, null, 2), 'utf8');
  log(`Exported keymap profile to ${path.basename(choice.filePath)}`);
  return { exported: true, filePath: choice.filePath };
});

ipcMain.handle('desk:keymap-import-profile', async () => {
  const choice = await dialog.showOpenDialog(win, {
    title: 'Import keymap profile',
    properties: ['openFile'],
    filters: [{ name: 'Keymap JSON', extensions: ['json'] }]
  });
  if (choice.canceled || !choice.filePaths[0]) {
    return { canceled: true };
  }
  const parsed = JSON.parse(fs.readFileSync(choice.filePaths[0], 'utf8'));
  const result = getKeymapStore().upsert({
    ...parsed,
    id: `imported-${Date.now()}`
  });
  log(`Imported keymap profile: ${result.profile.name}`);
  return result;
});

ipcMain.handle('desk:keymap-touch-down', async (_event, rawSerial, rawX, rawY, legacyFallback = false, pointerId = 0, rawW, rawH) => {
  const serial = validSerial(rawSerial);
  const x = validCoordinate(rawX, 'X');
  const y = validCoordinate(rawY, 'Y');
  const w = Number.isInteger(rawW) && rawW > 0 ? rawW : undefined;
  const h = Number.isInteger(rawH) && rawH > 0 ? rawH : undefined;
  if (streamManager.hasSession(serial) && streamManager.injectTouch(serial, 0, pointerId, x, y, w, h)) {
    return { mode: 'scrcpy', down: true };
  }
  return touchSessions.touchDown(serial, x, y, Boolean(legacyFallback));
});

ipcMain.handle('desk:keymap-touch-move', async (_event, rawSerial, rawX, rawY, legacyFallback = false, pointerId = 0, rawW, rawH) => {
  const serial = validSerial(rawSerial);
  const x = validCoordinate(rawX, 'X');
  const y = validCoordinate(rawY, 'Y');
  const w = Number.isInteger(rawW) && rawW > 0 ? rawW : undefined;
  const h = Number.isInteger(rawH) && rawH > 0 ? rawH : undefined;
  if (streamManager.hasSession(serial) && streamManager.injectTouch(serial, 2, pointerId, x, y, w, h)) {
    return { mode: 'scrcpy', moved: true };
  }
  return touchSessions.touchMove(serial, x, y, Boolean(legacyFallback));
});

ipcMain.handle('desk:keymap-touch-up', async (_event, rawSerial, rawX, rawY, legacyFallback = false, pointerId = 0, rawW, rawH) => {
  const serial = validSerial(rawSerial);
  const x = validCoordinate(rawX, 'X');
  const y = validCoordinate(rawY, 'Y');
  const w = Number.isInteger(rawW) && rawW > 0 ? rawW : undefined;
  const h = Number.isInteger(rawH) && rawH > 0 ? rawH : undefined;
  if (streamManager.hasSession(serial) && streamManager.injectTouch(serial, 1, pointerId, x, y, w, h)) {
    return { mode: 'scrcpy', up: true };
  }
  return touchSessions.touchUp(serial, x, y, Boolean(legacyFallback));
});

ipcMain.handle('desk:keymap-tap', async (_event, rawSerial, rawX, rawY, pointerId = 9, rawW, rawH) => {
  const serial = validSerial(rawSerial);
  const x = validCoordinate(rawX, 'X');
  const y = validCoordinate(rawY, 'Y');
  const w = Number.isInteger(rawW) && rawW > 0 ? rawW : undefined;
  const h = Number.isInteger(rawH) && rawH > 0 ? rawH : undefined;
  if (streamManager.hasSession(serial) && streamManager.injectTouch(serial, 0, pointerId, x, y, w, h)) {
    setTimeout(() => streamManager.injectTouch(serial, 1, pointerId, x, y, w, h), 24);
    return { mode: 'scrcpy', tapped: true, x, y };
  }
  return touchSessions.tap(serial, x, y);
});

ipcMain.handle('desk:keymap-swipe', async (_event, rawSerial, rawX1, rawY1, rawX2, rawY2, rawDuration = 220, rawW, rawH) => {
  const serial = validSerial(rawSerial);
  const x1 = validCoordinate(rawX1, 'Start X');
  const y1 = validCoordinate(rawY1, 'Start Y');
  const x2 = validCoordinate(rawX2, 'End X');
  const y2 = validCoordinate(rawY2, 'End Y');
  const duration = Number.isInteger(rawDuration) && rawDuration >= 40 && rawDuration <= 5000 ? rawDuration : 220;
  const w = Number.isInteger(rawW) && rawW > 0 ? rawW : undefined;
  const h = Number.isInteger(rawH) && rawH > 0 ? rawH : undefined;
  if (streamManager.hasSession(serial) && streamManager.injectTouch(serial, 0, 8, x1, y1, w, h)) {
    const steps = Math.max(4, Math.min(20, Math.round(duration / 16)));
    const stepMs = Math.max(8, Math.round(duration / steps));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ix = Math.round(x1 + (x2 - x1) * t);
      const iy = Math.round(y1 + (y2 - y1) * t);
      await new Promise(resolve => setTimeout(resolve, stepMs));
      streamManager.injectTouch(serial, 2, 8, ix, iy, w, h);
    }
    streamManager.injectTouch(serial, 1, 8, x2, y2, w, h);
    return { swiped: true, mode: 'scrcpy' };
  }
  return touchSessions.swipe(serial, x1, y1, x2, y2, duration);
});

ipcMain.handle('desk:keymap-session-stop', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  return { stopped: touchSessions.stopSession(serial) };
});

// ==========================================
// SDK MANAGER
// ==========================================

ipcMain.handle('desk:open-sdk-manager', async () => {
  const service = await ensureSdkInitialized();
  const target = service.getSdkPath() || service.getResolvedPaths().managedSdkDir;

  if (!target || !fs.existsSync(target)) {
    throw new Error('Built-in Android SDK directory was not found.');
  }

  await shell.openPath(target);

  return { opened: true, path: target };
});

ipcMain.handle('desk:sdk-status', async (_event, verifyChecksums = false) => {
  const service = await ensureSdkInitialized();
  return service.getStatus({ verifyChecksums: Boolean(verifyChecksums) });
});

ipcMain.handle('desk:sdk-health', async () => {
  const service = await ensureSdkInitialized();
  return service.getSdkHealth();
});

ipcMain.handle('desk:emulator-compatibility', async () => {
  const service = await ensureSdkInitialized();
  const resolved = service.getResolvedPaths();
  const emulatorAvailable = Boolean(resolved.tools?.emulator && fs.existsSync(resolved.tools.emulator));
  return getEmulatorCompatibility({
    targetPath: resolved.managedSdkDir,
    emulatorAvailable
  });
});

ipcMain.handle('desk:adb-restart', async () => {
  const service = await ensureSdkInitialized();
  const adb = requireTool('adb');
  const childEnv = service.getResolvedPaths().childEnv;
  log('Restarting built-in ADB server cleanly...');
  await run(adb, ['kill-server'], { env: childEnv }).catch(() => {});
  await new Promise(r => setTimeout(r, 250));
  await run(adb, ['start-server'], { env: childEnv });
  const refreshed = await refresh();
  log(`ADB server restarted (${refreshed.devices?.length || 0} device(s) detected).`);
  return refreshed;
});

ipcMain.handle('desk:sdk-verify', async () => {
  const service = await ensureSdkInitialized();
  const status = await service.getStatus({ verifyChecksums: true });
  log(`SDK integrity verification: ${status.integrity?.status || 'unknown'} (${status.integrity?.verifiedFiles || 0}/${status.integrity?.checkedFiles || 0} files)`);
  return status;
});

ipcMain.handle('desk:sdk-repair', async () => {
  const service = getSdkService();
  log('Repairing built-in Android SDK components...');
  const status = await service.repairSdk({ allowNetworkFallback: true });
  const resolved = service.getResolvedPaths();
  sdkPath = resolved.sdkPath;
  tools = resolved.tools;
  log(status.ready ? 'Built-in Android SDK repaired cleanly.' : 'Built-in Android SDK repair completed with warnings.', status.ready ? 'info' : 'warning');
  return status;
});

ipcMain.handle('desk:sdk-install-optional', async (_event, rawOptions = {}) => {
  const service = await ensureSdkInitialized();
  const status = await service.installOptionalSdk({
    acceptLicense: Boolean(rawOptions?.acceptLicense),
    packages: Array.isArray(rawOptions?.packages) ? rawOptions.packages : undefined,
    onProgress: message => {
      log(message);
      if (win && !win.isDestroyed()) {
        win.webContents.send('desk:sdk-progress', {
          message,
          time: new Date().toLocaleTimeString()
        });
      }
    }
  });
  const resolved = service.getResolvedPaths();
  sdkPath = resolved.sdkPath;
  tools = resolved.tools;
  return status;
});

// ==========================================
// INTERNET AUTO-UPDATE (GITHUB RELEASES)
// ==========================================

function compareSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

ipcMain.handle('desk:check-update', async () => {
  const currentVersion = app.getVersion();

  // Fast, rate-limit-free check via GitHub Releases redirect first
  try {
    const webRes = await fetch('https://github.com/mrchinnu1267-collab/EmuDesk/releases/latest', {
      method: 'HEAD',
      headers: { 'User-Agent': 'EmuDesk-Updater' },
      redirect: 'follow',
      signal: AbortSignal.timeout(5000)
    });
    if (webRes.ok) {
      const tagMatch = String(webRes.url || '').match(/\/releases\/tag\/([^/?#]+)/i);
      const tag = tagMatch ? tagMatch[1] : '';
      const latestVersion = tag.replace(/^v/i, '');
      if (latestVersion) {
        const assetName = `EmuDesk.Setup.${latestVersion}.exe`;
        return {
          currentVersion,
          latestVersion,
          hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
          assetName,
          downloadUrl: `https://github.com/mrchinnu1267-collab/EmuDesk/releases/download/${tag}/${assetName}`,
          releaseUrl: webRes.url || 'https://github.com/mrchinnu1267-collab/EmuDesk/releases/latest'
        };
      }
    }
  } catch { /* fall back to API */ }

  const res = await fetch('https://api.github.com/repos/mrchinnu1267-collab/EmuDesk/releases/latest', {
    headers: {
      'User-Agent': 'EmuDesk-Updater',
      Accept: 'application/vnd.github+json'
    },
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) {
    throw new Error(`Update check failed (HTTP ${res.status}).`);
  }
  const release = await res.json();
  const latestVersion = String(release.tag_name || '').replace(/^v/i, '');
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const exeAsset = assets.find(a => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.exe')) || null;
  const hasUpdate = Boolean(latestVersion && compareSemver(latestVersion, currentVersion) > 0);
  return {
    currentVersion,
    latestVersion: latestVersion || currentVersion,
    hasUpdate,
    assetName: exeAsset?.name || '',
    downloadUrl: exeAsset?.browser_download_url || '',
    releaseUrl: release.html_url || 'https://github.com/mrchinnu1267-collab/EmuDesk/releases/latest'
  };
});

ipcMain.handle('desk:install-update', async (_event, downloadUrl, assetName) => {
  if (
    typeof downloadUrl !== 'string' ||
    !downloadUrl.startsWith('https://github.com/mrchinnu1267-collab/EmuDesk/releases/download/') ||
    !downloadUrl.toLowerCase().endsWith('.exe')
  ) {
    throw new Error('Invalid update download URL.');
  }

  const safeName = path.basename(String(assetName || 'EmuDesk-Update.exe')).replace(/[^a-zA-Z0-9._-]/g, '_');
  const destPath = path.join(app.getPath('downloads'), safeName);

  log(`Downloading update ${safeName}...`);
  const res = await fetch(downloadUrl, {
    headers: { 'User-Agent': 'EmuDesk-Updater' },
    redirect: 'follow',
    signal: AbortSignal.timeout(120000)
  });
  if (!res.ok) {
    throw new Error(`Failed to download update (HTTP ${res.status}).`);
  }
  if (!res.body) {
    throw new Error('Downloaded update stream is empty.');
  }
  const { Readable } = require('node:stream');
  const { pipeline } = require('node:stream/promises');
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(destPath));
  const stat = fs.statSync(destPath);
  if (!stat.size) {
    throw new Error('Downloaded update file is empty.');
  }
  log(`Update saved to ${destPath}. Launching installer...`);
  const openError = await shell.openPath(destPath);
  if (openError) {
    shell.showItemInFolder(destPath);
    throw new Error(`Update downloaded to ${destPath}, but Windows blocked launching it (${openError}).`);
  }
  return { launched: true, path: destPath };
});

// ==========================================
// LOCAL USER ACCOUNTS & DATA STORAGE
// ==========================================

ipcMain.handle('desk:user-get-state', async () => {
  return getUserStore().getState();
});

ipcMain.handle('desk:user-register', async (_event, email, password, name) => {
  return getUserStore().register(email, password, name);
});

ipcMain.handle('desk:user-login', async (_event, email, password) => {
  return getUserStore().login(email, password);
});

ipcMain.handle('desk:user-request-otp', async (_event, email) => {
  return getUserStore().requestPasswordOtp(email);
});

ipcMain.handle('desk:user-reset-password', async (_event, email, otp, newPassword) => {
  return getUserStore().resetPasswordWithOtp(email, otp, newPassword);
});

ipcMain.handle('desk:user-save-data', async (_event, email, partialData) => {
  return getUserStore().saveUserData(email, partialData);
});

ipcMain.handle('desk:user-logout', async () => {
  return getUserStore().logout();
});

ipcMain.handle('desk:user-remove', async (_event, email) => {
  return getUserStore().removeAccount(email);
});

// ==========================================
// APPLICATION LIFECYCLE
// ==========================================

  app.whenReady().then(() => {
  createWindow();

  const dispEngine = getDisplayEngine();
  dispEngine.attachWindow(win);
  dispEngine.attachListeners();
  registerVirtualEngineIpc(ipcMain, {
    manager: getVirtualEngineManager(),
    dialog,
    getWindow: () => win,
    displayEngine: dispEngine,
    gpuEngine: getGpuEngine(),
    getDisplayInfo: () => dispEngine.getInfo()
  });

  // Initialize built-in SDK & ADB asynchronously after first paint so startup never freezes
  setTimeout(() => {
    ensureSdkInitialized({ initAdb: true, verifyChecksums: false }).catch(error => {
      log(`Built-in SDK initialization error: ${error.message}`, 'warning');
    });
  }, 1500);
  ipcMain.handle('desk:get-app-timer', async () => {
    return appSessionTimer
      ? appSessionTimer.getState()
      : { limitSeconds: DEFAULT_APP_SESSION_LIMIT_SECONDS, elapsedSeconds: 0, remainingSeconds: DEFAULT_APP_SESSION_LIMIT_SECONDS, expired: false };
  });

  ipcMain.handle('desk:set-app-timer-limit', async (_event, limitSeconds) => {
    const allowedLimit =
      Number(limitSeconds) === EXTENDED_APP_SESSION_LIMIT_SECONDS
        ? EXTENDED_APP_SESSION_LIMIT_SECONDS
        : DEFAULT_APP_SESSION_LIMIT_SECONDS;
    if (!appSessionTimer) {
      return {
        limitSeconds: allowedLimit,
        elapsedSeconds: 0,
        remainingSeconds: allowedLimit,
        expired: false
      };
    }
    return appSessionTimer.setLimitSeconds(allowedLimit);
  });

  ipcMain.handle('desk:consume-auth-callback', async () => {
    const url = pendingDeepLinkUrl;
    pendingDeepLinkUrl = null;
    return url || null;
  });

  ipcMain.handle('desk:open-external', async (_event, rawUrl) => {
    if (typeof rawUrl !== 'string') return { ok: false, error: 'Invalid URL' };
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:' || !parsed.hostname) {
        return { ok: false, error: 'Only HTTPS URLs are permitted.' };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Invalid URL' };
    }
  });

  appSessionTimer = new AppSessionTimer({
    limitSeconds: DEFAULT_APP_SESSION_LIMIT_SECONDS,
    onTick: state => {
      if (win && !win.isDestroyed()) {
        win.webContents.send('desk:app-timer-tick', state);
      }
    },
    onExpire: state => {
      log('2-hour application session limit reached. Closing EmuDesk automatically.', 'warning');
      if (win && !win.isDestroyed()) {
        win.webContents.send('desk:app-timer-expired', state);
      }
      streamManager.stopAll().catch(() => {});
      touchSessions.stopAll();
      getVirtualEngineManager().stopAll().catch(() => {});
      setTimeout(() => {
        app.quit();
      }, 3000);
    },
  });
  appSessionTimer.start();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  appSessionTimer?.stop();
  streamManager.stopAll().catch(() => {});
  touchSessions.stopAll();
  getVirtualEngineManager().stopAll().catch(() => {});
  for (const serial of [...scrcpyProcesses.keys()]) stopScrcpyProcess(serial);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
