
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const {
  findSdk,
  toolPaths,
  run,
  parseAvdList,
  parseDevices
} = require('./android-tools.cjs');

let win;
let sdkPath;
let tools;

const emulatorProcesses = new Map();
const scrcpyProcesses = new Map();

function findScrcpy() {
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
    throw new Error('scrcpy was not found. Install it with `winget install --exact Genymobile.scrcpy`, then restart Android Studio Desk.');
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
    backgroundColor: '#f6f8fc',
    title: 'Android Studio Desk',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function requireTool(name) {
  const value = tools?.[name];

  if (!value || !fs.existsSync(value)) {
    throw new Error(
      `${name} was not found. Install Android SDK Platform-Tools and Emulator.`
    );
  }

  return value;
}

async function refresh() {
  sdkPath = findSdk();
  tools = toolPaths(sdkPath);

  if (!sdkPath) {
    return {
      ready: false,
      sdkPath: null,
      avds: [],
      devices: [],
      message: 'Android SDK not detected.'
    };
  }

  let avds = [];
  let devices = [];

  try {
    const result = await run(requireTool('emulator'), ['-list-avds']);
    avds = parseAvdList(result.stdout);
  } catch (error) {
    log(error.message, 'warning');
  }

  try {
    const result = await run(requireTool('adb'), ['devices', '-l']);
    devices = parseDevices(result.stdout);
  } catch (error) {
    log(error.message, 'warning');
  }

  return {
    ready: true,
    sdkPath,
    avds,
    devices,
    message: 'Android SDK detected.'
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
// EMULATOR MANAGEMENT
// ==========================================

ipcMain.handle('desk:start-emulator', async (_event, rawName) => {
  const name = validAvd(rawName);
  const file = requireTool('emulator');

  const existing = emulatorProcesses.get(name);

  if (existing && !existing.killed) {
    throw new Error(`${name} is already starting.`);
  }

  const child = spawn(file, ['-avd', name], {
    windowsHide: true,
    detached: false,
    stdio: 'ignore'
  });

  emulatorProcesses.set(name, child);
  child.on('exit', () => emulatorProcesses.delete(name));

  log(`Launching Android virtual device: ${name}`);

  return {
    started: true,
    name,
    pid: child.pid
  };
});

ipcMain.handle('desk:stop-emulator', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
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

ipcMain.handle('desk:start-scrcpy', async (_event, rawSerial) => {
  const serial = validSerial(rawSerial);
  const current = scrcpyProcesses.get(serial);

  if (current && current.exitCode === null && !current.killed) {
    return { started: true, alreadyRunning: true, pid: current.pid };
  }

  const state = await run(requireTool('adb'), ['-s', serial, 'get-state']);
  if (state.stdout.trim() !== 'device') {
    throw new Error(`Device ${serial} is not ready. Check its ADB connection.`);
  }

  const executable = findScrcpy();
  const child = spawn(executable, [
    '-s', serial,
    '--window-title', `Android Studio Desk - ${serial}`
  ], { windowsHide: false, detached: false, stdio: 'ignore' });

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

// ==========================================
// MOUSE CLICK -> ANDROID TAP
// ==========================================

ipcMain.handle(
  'desk:mirror-tap',
  async (_event, rawSerial, rawX, rawY) => {
    const serial = validSerial(rawSerial);
    const x = validCoordinate(rawX, 'X');
    const y = validCoordinate(rawY, 'Y');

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
// SDK MANAGER
// ==========================================

ipcMain.handle('desk:open-sdk-manager', async () => {
  const sdk = sdkPath || findSdk();

  if (!sdk) {
    throw new Error('Android SDK not detected.');
  }

  await shell.openPath(sdk);

  return { opened: true };
});

// ==========================================
// APPLICATION LIFECYCLE
// ==========================================

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  for (const serial of [...scrcpyProcesses.keys()]) stopScrcpyProcess(serial);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
