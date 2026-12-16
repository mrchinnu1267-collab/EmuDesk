const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const { VirtualEngineManager } = require('../electron/virtual-engine/manager.cjs');
const { registerVirtualEngineIpc } = require('../electron/virtual-engine/ipc.cjs');
const { parseDevices } = require('../electron/android-tools.cjs');

function createTempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-virtual-test-'));
}

function createMockChild(pid = 4242) {
  const child = new EventEmitter();
  child.pid = pid;
  child.exitCode = null;
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    child.exitCode = 0;
  };
  return child;
}

test('VirtualEngineManager isolates storage and allocates ports outside physical/standard AVD range', async () => {
  const rootDir = createTempRoot();
  const spawnCalls = [];
  const mockChild = createMockChild(5151);

  const manager = new VirtualEngineManager({
    rootDir,
    getToolPath: name => (name === 'emulator' ? 'C:\\sdk\\emulator.exe' : 'C:\\sdk\\adb.exe'),
    spawnFn: (file, args, opts) => {
      spawnCalls.push({ file, args, opts });
      return mockChild;
    },
    runFn: async () => ({ stdout: '', stderr: '' })
  });

  const created = await manager.create({
    id: 'virt-playtest',
    name: 'Playtest VM',
    ramMb: 4096,
    cpuCores: 4
  });

  assert.equal(created.id, 'virt-playtest');
  assert.equal(created.state, 'stopped');
  assert.ok(fs.existsSync(path.join(rootDir, 'instances.json')));
  assert.ok(!fs.existsSync(path.join(rootDir, 'keymap-profiles.json')));

  const started = await manager.start('virt-playtest', { headless: true, gpuMode: 'angle' });
  assert.equal(started.state, 'running');
  assert.equal(started.consolePort, 5650);
  assert.equal(started.adbPort, 5651);
  assert.equal(started.grpcPort, 8650);
  assert.equal(started.adbSerial, 'emulator-5650');

  // Verify ANDROID_AVD_HOME is isolated and -ports/-grpc/-grpc-use-token are passed
  assert.equal(spawnCalls.length, 1);
  assert.equal(spawnCalls[0].opts.env.ANDROID_AVD_HOME, path.join(rootDir, 'avds'));
  assert.ok(spawnCalls[0].args.includes('-ports'));
  assert.ok(spawnCalls[0].args.includes('5650,5651'));
  assert.ok(spawnCalls[0].args.includes('-grpc'));
  assert.ok(spawnCalls[0].args.includes('8650'));
  assert.ok(spawnCalls[0].args.includes('-grpc-use-token'));

  // Verify physical device discovery filter excludes active virtual endpoints but keeps physical & legacy AVDs
  const adbOutput = [
    'List of devices attached',
    'ZA2235ZZRN\tdevice product:phone model:Pixel_8',
    'emulator-5554\tdevice product:sdk_gphone',
    'emulator-5650\tdevice product:emudesk_virt',
    '127.0.0.1:5651\tdevice product:emudesk_virt'
  ].join('\n');

  const physicalOnly = parseDevices(adbOutput).filter(d => !manager.isVirtualSerial(d.serial));
  assert.deepEqual(physicalOnly.map(d => d.serial), ['ZA2235ZZRN', 'emulator-5554']);

  await manager.stopAll();
  assert.equal(manager.isVirtualSerial('emulator-5650'), false);
  fs.rmSync(rootDir, { recursive: true, force: true });
});

test('VirtualEngineManager cleans up ports and transitions state on unexpected process crash', async () => {
  const rootDir = createTempRoot();
  const mockChild = createMockChild(7777);

  const manager = new VirtualEngineManager({
    rootDir,
    getToolPath: name => (name === 'emulator' ? 'C:\\sdk\\emulator.exe' : null),
    spawnFn: () => mockChild,
    runFn: async () => ({ stdout: '', stderr: '' })
  });

  await manager.create({ id: 'virt-crash', name: 'Crash Test' });
  const running = await manager.start('virt-crash');
  assert.equal(running.state, 'running');
  assert.equal(manager.isVirtualSerial('emulator-5650'), true);

  // Simulate unexpected emulator exit
  mockChild.exitCode = 139;
  mockChild.emit('exit', 139);

  const afterCrash = manager.status('virt-crash');
  assert.equal(afterCrash.state, 'stopped');
  assert.equal(afterCrash.consolePort, null);
  assert.equal(manager.isVirtualSerial('emulator-5650'), false);

  // Ports should be reusable after crash cleanup
  const restarted = await manager.start('virt-crash');
  assert.equal(restarted.consolePort, 5650);
  await manager.stopAll();
  fs.rmSync(rootDir, { recursive: true, force: true });
});

test('VirtualEngineManager.listApps and launchApp support Play Store detection and package launch', async () => {
  const rootDir = createTempRoot();
  const mockChild = createMockChild(6262);
  const launchedCmds = [];
  const manager = new VirtualEngineManager({
    rootDir,
    getToolPath: name => (name === 'emulator' ? 'C:\\sdk\\emulator.exe' : 'C:\\sdk\\adb.exe'),
    spawnFn: () => mockChild,
    runFn: async (_file, args) => {
      launchedCmds.push(args.join(' '));
      if (args.includes('get-state')) return { stdout: 'device', stderr: '' };
      if (args.includes('packages')) return { stdout: 'package:com.example.game\n', stderr: '' };
      if (args.includes('com.android.vending') && args.includes('path')) return { stdout: 'package:/system/priv-app/Phonesky/Phonesky.apk', stderr: '' };
      return { stdout: '', stderr: '' };
    }
  });

  const created = await manager.create({
    id: 'virt-play',
    name: 'Play VM',
    playStoreEnabled: true
  });
  assert.equal(created.playStoreEnabled, true);
  await manager.start('virt-play');

  const appsRes = await manager.listApps('virt-play');
  assert.equal(appsRes.adbReady, true);
  assert.equal(appsRes.playStoreInstalled, true);
  assert.deepEqual(appsRes.apps, [{ packageName: 'com.example.game', name: 'Game' }]);

  const openPlay = await manager.launchApp('virt-play', 'com.android.vending');
  assert.equal(openPlay.launched, true);
  assert.ok(launchedCmds.some(c => c.includes('am start') && c.includes('com.android.vending')));

  await manager.stopAll();
  fs.rmSync(rootDir, { recursive: true, force: true });
});

test('VirtualEngineManager validates inputs and rolls back directory on create failure', async () => {
  const rootDir = createTempRoot();
  const manager = new VirtualEngineManager({
    rootDir,
    studioAvdHome: null,
    getToolPath: () => null
  });

  await assert.rejects(() => manager.create({ name: '' }), /name is required/i);
  await assert.rejects(() => manager.create({ name: 'Bad Image', systemImage: 'bad;image' }), /invalid system image/i);
  await assert.rejects(
    () => manager.create({ id: 'virt-sdk-missing', name: 'Needs SDK', systemImage: 'system-images;android-34;google_apis;x86_64' }),
    /avdmanager not found/i
  );

  assert.equal(manager.list().length, 0);
  assert.equal(fs.existsSync(path.join(rootDir, 'avds', 'emudesk_virt-sdk-missing.avd')), false);
  fs.rmSync(rootDir, { recursive: true, force: true });
});

test('registerVirtualEngineIpc registers only isolated desk:virtual-* channels', async () => {
  const rootDir = createTempRoot();
  const manager = new VirtualEngineManager({ rootDir, studioAvdHome: null });
  const handlers = new Map();
  const mockIpcMain = {
    handle: (channel, fn) => handlers.set(channel, fn)
  };

  registerVirtualEngineIpc(mockIpcMain, { manager });

  assert.deepEqual([...handlers.keys()].sort(), [
    'desk:virtual-audio-start',
    'desk:virtual-audio-stop',
    'desk:virtual-boot-status',
    'desk:virtual-clone',
    'desk:virtual-create',
    'desk:virtual-delete',
    'desk:virtual-display-info',
    'desk:virtual-fps-target',
    'desk:virtual-frame',
    'desk:virtual-frame-start',
    'desk:virtual-frame-stop',
    'desk:virtual-gpu-set',
    'desk:virtual-gpu-state',
    'desk:virtual-gpu-telemetry',
    'desk:virtual-h264-start',
    'desk:virtual-h264-stop',
    'desk:virtual-install',
    'desk:virtual-key-event',
    'desk:virtual-key-text',
    'desk:virtual-launch-app',
    'desk:virtual-list',
    'desk:virtual-list-apps',
    'desk:virtual-logs',
    'desk:virtual-open-playstore',
    'desk:virtual-restart',
    'desk:virtual-set-display-prefs',
    'desk:virtual-snapshot-load',
    'desk:virtual-snapshot-save',
    'desk:virtual-snapshots',
    'desk:virtual-start',
    'desk:virtual-status',
    'desk:virtual-stop',
    'desk:virtual-touch-down',
    'desk:virtual-touch-move',
    'desk:virtual-touch-release-all',
    'desk:virtual-touch-swipe',
    'desk:virtual-touch-tap',
    'desk:virtual-touch-up',
    'desk:virtual-update'
  ]);

  const listResult = await handlers.get('desk:virtual-list')();
  assert.deepEqual(listResult, { instances: [] });

  fs.rmSync(rootDir, { recursive: true, force: true });
});

test('VirtualEngineManager.getBootStatus distinguishes gRPC readiness from Android launcher boot properties', async () => {
  const rootDir = createTempRoot();
  const mockChild = createMockChild(6161);
  const manager = new VirtualEngineManager({
    rootDir,
    getToolPath: name => (name === 'emulator' ? 'C:\\sdk\\emulator.exe' : 'C:\\sdk\\adb.exe'),
    spawnFn: () => mockChild,
    runFn: async (_file, args) => {
      if (args.includes('get-state')) return { stdout: 'device', stderr: '' };
      if (args.includes('sys.boot_completed')) return { stdout: '1', stderr: '' };
      if (args.includes('dev.bootcomplete')) return { stdout: '1', stderr: '' };
      if (args.includes('init.svc.bootanim')) return { stdout: 'running', stderr: '' };
      return { stdout: '', stderr: '' };
    }
  });

  await manager.create({ id: 'virt-bootcheck', name: 'Boot Check' });
  await manager.start('virt-bootcheck');
  const bootStatus = await manager.getBootStatus('virt-bootcheck');
  assert.equal(bootStatus.adbAuthorized, true);
  assert.equal(bootStatus.sysBootCompleted, true);
  assert.equal(bootStatus.bootAnimStopped, false);
  assert.equal(bootStatus.launcherReady, false);

  await manager.stopAll();
  fs.rmSync(rootDir, { recursive: true, force: true });
});

test('VirtualEngineManager.listApps and launchApp support Play Store detection and package launch', async () => {
  const rootDir = createTempRoot();
  const mockChild = createMockChild(6262);
  const launchedCmds = [];
  const manager = new VirtualEngineManager({
    rootDir,
    getToolPath: name => (name === 'emulator' ? 'C:\\sdk\\emulator.exe' : 'C:\\sdk\\adb.exe'),
    spawnFn: () => mockChild,
    runFn: async (_file, args) => {
      launchedCmds.push(args.join(' '));
      if (args.includes('get-state')) return { stdout: 'device', stderr: '' };
      if (args.includes('packages')) return { stdout: 'package:com.example.game\n', stderr: '' };
      if (args.includes('com.android.vending') && args.includes('path')) return { stdout: 'package:/system/priv-app/Phonesky/Phonesky.apk', stderr: '' };
      return { stdout: '', stderr: '' };
    }
  });

  const created = await manager.create({
    id: 'virt-play',
    name: 'Play VM',
    playStoreEnabled: true
  });
  assert.equal(created.playStoreEnabled, true);
  await manager.start('virt-play');

  const appsRes = await manager.listApps('virt-play');
  assert.equal(appsRes.adbReady, true);
  assert.equal(appsRes.playStoreInstalled, true);
  assert.deepEqual(appsRes.apps, [{ packageName: 'com.example.game', name: 'Game' }]);

  const openPlay = await manager.launchApp('virt-play', 'com.android.vending');
  assert.equal(openPlay.launched, true);
  assert.ok(launchedCmds.some(c => c.includes('am start') && c.includes('com.android.vending')));

  await manager.stopAll();
  fs.rmSync(rootDir, { recursive: true, force: true });
});

test('VirtualEngineManager discovers Android Studio Play Store AVDs non-destructively and prevents duplicates', async () => {
  const rootDir = createTempRoot();
  const studioAvdHome = createTempRoot();
  const avdDir = path.join(studioAvdHome, 'Medium_Phone.avd');
  fs.mkdirSync(avdDir, { recursive: true });
  fs.writeFileSync(path.join(studioAvdHome, 'Medium_Phone_API_37.0.ini'), `avd.ini.encoding=UTF-8\npath=${avdDir}\ntarget=android-37.0\n`, 'utf8');
  fs.writeFileSync(
    path.join(avdDir, 'config.ini'),
    'PlayStore.enabled=true\nabi.type=x86_64\nhw.cpu.ncore=8\nhw.ramSize=2048\nimage.sysdir.1=system-images\\android-37.0\\google_apis_playstore\\x86_64\\\n',
    'utf8'
  );

  const spawnCalls = [];
  const mockChild = createMockChild(7373);
  const manager = new VirtualEngineManager({
    rootDir,
    studioAvdHome,
    getToolPath: name => (name === 'emulator' ? 'C:\\sdk\\emulator.exe' : 'C:\\sdk\\adb.exe'),
    spawnFn: (file, args, opts) => {
      spawnCalls.push({ file, args, opts });
      return mockChild;
    },
    runFn: async (_file, args) => {
      if (args.includes('get-state')) return { stdout: 'device', stderr: '' };
      if (args.includes('packages')) return { stdout: 'package:com.garena.game.ffi\n', stderr: '' };
      if (args.includes('com.android.vending') && args.includes('path')) return { stdout: 'package:/product/priv-app/Phonesky/Phonesky.apk', stderr: '' };
      return { stdout: '', stderr: '' };
    }
  });

  const list = manager.list();
  const studioInst = list.find(i => i.id === 'studio-Medium_Phone_API_37_0');
  assert.ok(studioInst);
  assert.equal(studioInst.source, 'android-studio');
  assert.equal(studioInst.playStoreEnabled, true);
  assert.equal(studioInst.apiLevel, 37);
  assert.equal(studioInst.systemImage, 'system-images;android-37.0;google_apis_playstore;x86_64');

  const started = await manager.start(studioInst.id, { headless: true });
  assert.equal(started.state, 'running');
  assert.equal(spawnCalls[0].opts.env.ANDROID_AVD_HOME, studioAvdHome);
  await assert.rejects(() => manager.start(studioInst.id), /already running/);

  const apps = await manager.listApps(studioInst.id);
  assert.equal(apps.playStoreInstalled, true);
  assert.deepEqual(apps.apps, [{ packageName: 'com.garena.game.ffi', name: 'Free Fire India' }]);

  await manager.stopAll();
  fs.rmSync(rootDir, { recursive: true, force: true });
  fs.rmSync(studioAvdHome, { recursive: true, force: true });
});

test('Game Center listApps excludes non-launchable helper packages and classifies games with icon extraction', async () => {
  const { parseLauncherActivities, parseBadging, extractBestIconDataUrl } = require('../electron/virtual-engine/app-catalog.cjs');
  const rootDir = createTempRoot();
  const mockChild = createMockChild(8484);

  const manager = new VirtualEngineManager({
    rootDir,
    studioAvdHome: null,
    getToolPath: name => (name === 'emulator' ? 'C:\\sdk\\emulator.exe' : 'C:\\sdk\\adb.exe'),
    spawnFn: () => mockChild,
    runFn: async (_file, args) => {
      if (args.includes('get-state')) return { stdout: 'device', stderr: '' };
      if (args.includes('packages')) {
        return {
          stdout: [
            'package:com.garena.game.ffi',
            'package:com.google.android.contactkeys',
            'package:com.google.android.safetycore',
            'package:com.example.utility'
          ].join('\n'),
          stderr: ''
        };
      }
      if (args.includes('query-activities')) {
        return {
          stdout: [
            'com.garena.game.ffi/com.dts.freefireth.FFMainActivity',
            'com.example.utility/.MainActivity'
          ].join('\n'),
          stderr: ''
        };
      }
      if (args.includes('com.android.vending') && args.includes('path')) {
        return { stdout: 'package:/product/priv-app/Phonesky/Phonesky.apk', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    }
  });

  await manager.create({ id: 'virt-gc', name: 'Game Center VM' });
  await manager.start('virt-gc', { headless: true });

  const detailed = await manager.listApps('virt-gc', { includeGameMeta: true });
  assert.equal(detailed.playStoreInstalled, true);
  assert.deepEqual(
    detailed.apps.map(a => ({ packageName: a.packageName, name: a.name, category: a.category, launchComponent: a.launchComponent })),
    [
      { packageName: 'com.example.utility', name: 'Utility', category: 'Apps', launchComponent: 'com.example.utility/.MainActivity' },
      { packageName: 'com.garena.game.ffi', name: 'Free Fire India', category: 'Games', launchComponent: 'com.garena.game.ffi/com.dts.freefireth.FFMainActivity' }
    ]
  );

  // Verify badging & stored ZIP icon extraction
  const badging = parseBadging("application-label:'Free Fire India'\napplication-icon-480:'res/mipmap-xxhdpi/ic_launcher.png'\n");
  assert.equal(badging.label, 'Free Fire India');
  assert.equal(badging.iconCandidates[0].path, 'res/mipmap-xxhdpi/ic_launcher.png');

  const name = 'res/mipmap-xxhdpi/ic_launcher.png';
  const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const nameBuf = Buffer.from(name, 'utf8');
  const localHdr = Buffer.alloc(30 + nameBuf.length);
  localHdr.writeUInt32LE(0x04034b50, 0);
  localHdr.writeUInt16LE(20, 4);
  localHdr.writeUInt16LE(0, 8);
  localHdr.writeUInt32LE(payload.length, 18);
  localHdr.writeUInt32LE(payload.length, 22);
  localHdr.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(localHdr, 30);

  const cdHdr = Buffer.alloc(46 + nameBuf.length);
  cdHdr.writeUInt32LE(0x02014b50, 0);
  cdHdr.writeUInt16LE(20, 4);
  cdHdr.writeUInt16LE(20, 6);
  cdHdr.writeUInt16LE(0, 10);
  cdHdr.writeUInt32LE(payload.length, 20);
  cdHdr.writeUInt32LE(payload.length, 24);
  cdHdr.writeUInt16LE(nameBuf.length, 28);
  cdHdr.writeUInt32LE(0, 42);
  nameBuf.copy(cdHdr, 46);

  const cdOffset = localHdr.length + payload.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdHdr.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  const fakeApk = path.join(rootDir, 'test.apk');
  fs.writeFileSync(fakeApk, Buffer.concat([localHdr, payload, cdHdr, eocd]));
  const dataUrl = extractBestIconDataUrl(fakeApk, badging.iconCandidates.map(c => c.path));
  assert.equal(dataUrl, `data:image/png;base64,${payload.toString('base64')}`);
  assert.equal(parseLauncherActivities('com.a.b/.Main\n').get('com.a.b'), 'com.a.b/.Main');

  await manager.stopAll();
  fs.rmSync(rootDir, { recursive: true, force: true });
});

test('Multi-Instance Manager creates, updates config.ini, clones independently, deletes safely, and protects Android Studio AVDs', async () => {
  const rootDir = createTempRoot();
  const studioAvdHome = createTempRoot();
  const studioAvdDir = path.join(studioAvdHome, 'Protected_AVD.avd');
  fs.mkdirSync(studioAvdDir, { recursive: true });
  fs.writeFileSync(path.join(studioAvdHome, 'Protected_AVD.ini'), `path=${studioAvdDir}\ntarget=android-37\n`, 'utf8');
  const studioConfigPath = path.join(studioAvdDir, 'config.ini');
  fs.writeFileSync(studioConfigPath, 'hw.cpu.ncore=4\nhw.ramSize=2048\nPlayStore.enabled=yes\nimage.sysdir.1=system-images\\android-37.0\\google_apis_playstore\\x86_64\\\n', 'utf8');

  const spawnCalls = [];
  let nextPid = 9100;
  const manager = new VirtualEngineManager({
    rootDir,
    studioAvdHome,
    getToolPath: name => {
      if (name === 'avdmanager') return 'C:\\sdk\\avdmanager';
      if (name === 'emulator') return 'C:\\sdk\\emulator.exe';
      return 'C:\\sdk\\adb.exe';
    },
    spawnFn: (file, args, opts) => {
      spawnCalls.push({ file, args, opts });
      if (String(file).includes('avdmanager')) {
        const avdName = args[args.indexOf('-n') + 1];
        const avdDir = path.join(rootDir, 'avds', `${avdName}.avd`);
        fs.mkdirSync(avdDir, { recursive: true });
        fs.writeFileSync(path.join(rootDir, 'avds', `${avdName}.ini`), `avd.ini.encoding=UTF-8\npath=${avdDir}\ntarget=android-37\n`, 'utf8');
        fs.writeFileSync(path.join(avdDir, 'config.ini'), 'hw.cpu.ncore = 2\nhw.ramSize = 1536M\nhw.lcd.width = 1080\nhw.lcd.height = 2400\nhw.lcd.density = 420\nhw.gpu.mode = auto\n', 'utf8');
        fs.writeFileSync(path.join(avdDir, 'userdata-qemu.img'), 'original-disk-data', 'utf8');
        fs.writeFileSync(path.join(avdDir, 'multiinstance.lock'), 'lock', 'utf8');
        const c = createMockChild(nextPid++);
        queueMicrotask(() => c.emit('close', 0));
        return c;
      }
      return createMockChild(nextPid++);
    },
    runFn: async () => ({ stdout: '', stderr: '' })
  });

  // Invalid config rejections
  await assert.rejects(() => manager.create({ name: 'Bad CPU', cpuCores: 12 }), /CPU cores must be/i);
  await assert.rejects(() => manager.create({ name: 'Bad RAM', ramMb: 256 }), /RAM \(MB\) must be/i);
  await assert.rejects(() => manager.create({ name: 'Bad DPI', dpi: 50 }), /DPI must be/i);
  await assert.rejects(() => manager.create({ name: 'Bad GPU', gpuMode: 'vulkan' }), /Graphics renderer/i);

  // Create managed instance with custom settings -> persisted to config.ini
  const created = await manager.create({
    id: 'virt-mi-1',
    name: 'Gaming Primary',
    cpuCores: 4,
    ramMb: 4096,
    width: 900,
    height: 1600,
    dpi: 360,
    gpuMode: 'angle',
    systemImage: 'system-images;android-37.0;google_apis_playstore;x86_64'
  });
  const srcConfigIni = fs.readFileSync(path.join(rootDir, 'avds', 'emudesk_virt-mi-1.avd', 'config.ini'), 'utf8');
  assert.match(srcConfigIni, /hw\.cpu\.ncore=4/);
  assert.match(srcConfigIni, /hw\.ramSize=4096/);
  assert.match(srcConfigIni, /hw\.lcd\.width=900/);
  assert.match(srcConfigIni, /hw\.lcd\.height=1600/);
  assert.match(srcConfigIni, /hw\.lcd\.density=360/);
  assert.match(srcConfigIni, /hw\.gpu\.mode=angle_indirect/);

  // Update while stopped -> updates config.ini & instances.json
  const updated = await manager.updateInstance(created.id, {
    name: 'Gaming Tuned',
    cpuCores: 6,
    ramMb: 6144,
    width: 720,
    height: 1280,
    dpi: 320,
    gpuMode: 'swiftshader'
  });
  assert.equal(updated.name, 'Gaming Tuned');
  assert.equal(updated.cpuCores, 6);
  assert.equal(updated.gpuMode, 'swiftshader');
  const updatedIni = fs.readFileSync(path.join(rootDir, 'avds', 'emudesk_virt-mi-1.avd', 'config.ini'), 'utf8');
  assert.match(updatedIni, /hw\.cpu\.ncore=6/);
  assert.match(updatedIni, /hw\.ramSize=6144/);
  assert.match(updatedIni, /hw\.lcd\.width=720/);
  assert.match(updatedIni, /hw\.gpu\.mode=swiftshader_indirect/);

  // Clone while stopped -> independent directory, ini, config, no lock files
  const cloned = await manager.cloneInstance(created.id);
  assert.notEqual(cloned.id, created.id);
  assert.equal(cloned.name, 'Gaming Tuned (Clone)');
  assert.equal(cloned.cpuCores, 6);
  const cloneDir = path.join(rootDir, 'avds', `${cloned.avdName}.avd`);
  assert.ok(fs.existsSync(path.join(cloneDir, 'userdata-qemu.img')));
  assert.equal(fs.existsSync(path.join(cloneDir, 'multiinstance.lock')), false);
  const cloneRootIni = fs.readFileSync(path.join(rootDir, 'avds', `${cloned.avdName}.ini`), 'utf8');
  assert.ok(cloneRootIni.includes(cloneDir));
  assert.equal(/^\s*path\.rel=/m.test(cloneRootIni), false);

  // Both original and clone can start concurrently on separate ports, and running blocks update/clone
  const runOrig = await manager.start(created.id, { headless: true });
  const runClone = await manager.start(cloned.id, { headless: true });
  assert.notEqual(runOrig.consolePort, runClone.consolePort);
  assert.notEqual(runOrig.grpcPort, runClone.grpcPort);
  await assert.rejects(() => manager.updateInstance(created.id, { cpuCores: 2 }), /currently running/i);
  await assert.rejects(() => manager.cloneInstance(created.id), /Stop .* before cloning/i);

  // Delete requires confirmation, stops running instance, removes only its managed files
  await assert.rejects(() => manager.deleteInstance(cloned.id), /Confirmation required/i);
  const delRes = await manager.deleteInstance(cloned.id, { confirmed: true });
  assert.equal(delRes.deleted, true);
  assert.equal(fs.existsSync(cloneDir), false);
  assert.equal(fs.existsSync(path.join(rootDir, 'avds', `${cloned.avdName}.ini`)), false);
  assert.ok(fs.existsSync(path.join(rootDir, 'avds', 'emudesk_virt-mi-1.avd', 'userdata-qemu.img')));

  // Protected Android Studio AVD cannot be updated, cloned, or deleted
  const studioId = 'studio-Protected_AVD';
  await assert.rejects(() => manager.updateInstance(studioId, { cpuCores: 2 }), /protected/i);
  await assert.rejects(() => manager.cloneInstance(studioId), /protected/i);
  await assert.rejects(() => manager.deleteInstance(studioId, { confirmed: true }), /protected/i);
  assert.ok(fs.existsSync(studioConfigPath));

  // IPC validation for new handlers
  const handlers = new Map();
  registerVirtualEngineIpc({ handle: (ch, fn) => handlers.set(ch, fn) }, { manager });
  await assert.rejects(() => handlers.get('desk:virtual-update')(null, 'bad id!', {}), /Invalid virtual instance ID/i);
  await assert.rejects(() => handlers.get('desk:virtual-clone')(null, studioId, {}), /protected/i);
  await assert.rejects(() => handlers.get('desk:virtual-delete')(null, studioId, { confirmed: true }), /protected/i);

  await manager.stopAll();
  fs.rmSync(rootDir, { recursive: true, force: true });
  fs.rmSync(studioAvdHome, { recursive: true, force: true });
});
