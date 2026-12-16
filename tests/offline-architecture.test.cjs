const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { BuiltInSdkService, computeFileSha256 } = require('../electron/sdk-service.cjs');
const { getEmulatorCompatibility } = require('../electron/performance.cjs');
const { buildScrcpyLaunchArgs } = require('../electron/scrcpy-stream.cjs');

function writeWithSha(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(content));
  return computeFileSha256(filePath);
}

function createFullOfflineBundle(rootDir, sdkVersion = '37.0.3') {
  const ptFiles = [
    'adb.exe',
    'fastboot.exe',
    'AdbWinApi.dll',
    'AdbWinUsbApi.dll'
  ].map(name => ({
    path: name,
    ...writeWithSha(path.join(rootDir, 'android-sdk', 'platform-tools', name), `pt-${name}-${sdkVersion}`)
  }));

  const scFiles = [
    'scrcpy.exe',
    'scrcpy-server',
    'SDL2.dll',
    'avcodec-61.dll',
    'avformat-61.dll',
    'avutil-59.dll',
    'swresample-5.dll',
    'libusb-1.0.dll'
  ].map(name => ({
    path: name,
    ...writeWithSha(path.join(rootDir, 'scrcpy', name), `sc-${name}-${sdkVersion}`)
  }));

  writeWithSha(path.join(rootDir, 'android-sdk', 'licenses', 'README-LICENSES.txt'), 'Apache-2.0');
  writeWithSha(path.join(rootDir, 'LICENSES-THIRD-PARTY.md'), '# Licenses');

  const manifest = {
    schemaVersion: 1,
    generatedAt: '2026-12-16T08:00:00.000Z',
    platform: 'win32-x64',
    sdkVersion,
    components: {
      'platform-tools': {
        id: 'platform-tools',
        name: 'Android SDK Platform-Tools',
        version: sdkVersion,
        mandatory: true,
        bundled: true,
        license: 'Apache-2.0',
        relativeRoot: 'android-sdk/platform-tools',
        files: ptFiles
      },
      scrcpy: {
        id: 'scrcpy',
        name: 'scrcpy',
        version: '3.1',
        mandatory: true,
        bundled: true,
        license: 'Apache-2.0 / zlib / LGPL-2.1',
        relativeRoot: 'scrcpy',
        files: scFiles
      }
    }
  };
  fs.writeFileSync(path.join(rootDir, 'sdk-manifest.json'), JSON.stringify(manifest, null, 2));
}

function mockRun() {
  return async (_file, args) => {
    if (args[0] === 'version') return { stdout: 'Android Debug Bridge version 1.0.41\nVersion 37.0.3-16887417', stderr: '' };
    if (args[0] === '--version') return { stdout: 'scrcpy 3.1', stderr: '' };
    return { stdout: '', stderr: '' };
  };
}

test('BuiltInSdkService exposes required Section 4 APIs and works 100% offline', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-offline-api-'));
  try {
    const bundled = path.join(tmp, 'bundled');
    const managed = path.join(tmp, 'managed');
    createFullOfflineBundle(bundled);

    const svc = new BuiltInSdkService({
      bundledToolsDir: bundled,
      managedRootDir: managed,
      env: {},
      platform: 'win32',
      home: tmp,
      allowExternalSupplemental: false,
      runFn: mockRun(),
      fetchFn: async () => {
        throw new Error('Network access must not be used for offline bundled initialization or repair');
      }
    });

    const init = await svc.initializeBundledSdk({ initAdb: true, verifyChecksums: true });
    assert.equal(init.ready, true);
    assert.equal(init.offlineReady, true);

    const integrity = svc.verifySdkIntegrity();
    assert.equal(integrity.verified, true);

    const deps = svc.validateRuntimeDependencies();
    assert.equal(deps.valid, true);
    assert.deepEqual(deps.missing, []);

    const versions = await svc.getInstalledVersions();
    assert.equal(versions.sdkVersion, '37.0.3');
    assert.equal(versions.adbVersion, '37.0.3-16887417');
    assert.equal(versions.scrcpyVersion, '3.1');

    const storage = svc.getStorageUsage();
    assert.ok(storage.totalBytes > 0);
    assert.ok(storage.platformToolsBytes > 0);
    assert.ok(storage.scrcpyBytes > 0);

    const components = await svc.detectSdkComponents();
    assert.ok(Array.isArray(components));
    assert.ok(components.some(c => c.id === 'platform-tools' && c.healthy));
    assert.ok(components.some(c => c.id === 'scrcpy' && c.healthy));

    const health = await svc.getSdkHealth();
    assert.equal(health.healthy, true);
    assert.equal(health.offlineReady, true);
    assert.equal(health.runtimeDependencies.valid, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('validateRuntimeDependencies detects missing DLLs and repairSdkFromBundle restores them atomically without network', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-offline-dll-'));
  try {
    const bundled = path.join(tmp, 'bundled');
    const managed = path.join(tmp, 'managed');
    createFullOfflineBundle(bundled);

    const svc = new BuiltInSdkService({
      bundledToolsDir: bundled,
      managedRootDir: managed,
      env: {},
      platform: 'win32',
      home: tmp,
      allowExternalSupplemental: false,
      runFn: mockRun(),
      fetchFn: async () => {
        throw new Error('Must not hit network during repairSdkFromBundle');
      }
    });

    await svc.initializeBundledSdk({ initAdb: false, verifyChecksums: true });

    // Remove runtime DLL and corrupt scrcpy-server
    fs.rmSync(path.join(managed, 'scrcpy', 'SDL2.dll'));
    fs.writeFileSync(path.join(managed, 'android-sdk', 'platform-tools', 'AdbWinApi.dll'), 'BAD');

    const depsBroken = svc.validateRuntimeDependencies();
    assert.equal(depsBroken.valid, false);
    assert.ok(depsBroken.missing.includes('scrcpy/SDL2.dll'));

    const repaired = await svc.repairSdkFromBundle();
    assert.equal(repaired.ready, true);
    assert.equal(repaired.integrity.verified, true);
    assert.equal(svc.validateRuntimeDependencies().valid, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('buildScrcpyLaunchArgs builds safe validated scrcpy CLI flags for resolution, FPS, bitrate, audio, and fullscreen', () => {
  const args = buildScrcpyLaunchArgs('ZA2235ZZRN', {
    maxFps: 120,
    videoBitRate: '20M',
    maxSize: 1920,
    audio: true,
    fullscreen: true
  });
  assert.ok(args.includes('-s'));
  assert.ok(args.includes('ZA2235ZZRN'));
  assert.ok(args.includes('--max-fps'));
  assert.ok(args.includes('120'));
  assert.ok(args.includes('--video-bit-rate'));
  assert.ok(args.includes('20M'));
  assert.ok(args.includes('--max-size'));
  assert.ok(args.includes('1920'));
  assert.ok(args.includes('--fullscreen'));
  assert.ok(!args.includes('--no-audio'));

  // Rejects unsafe bitrate strings cleanly by clamping to default 16M
  const safeArgs = buildScrcpyLaunchArgs('ZA2235ZZRN', { videoBitRate: '16M;rm -rf', audio: false });
  assert.ok(safeArgs.includes('16M'));
  assert.ok(safeArgs.includes('--no-audio'));
});

test('getEmulatorCompatibility checks CPU virtualization, RAM, and disk space safely without modifying AVDs', async () => {
  const compat = await getEmulatorCompatibility({
    targetPath: os.tmpdir(),
    emulatorAvailable: false,
    checkVirtualizationFn: async () => ({
      virtualizationSupported: true,
      firmwareEnabled: true,
      hypervisorAvailable: true,
      source: 'mock'
    })
  });
  assert.equal(typeof compat.totalRamMb, 'number');
  assert.equal(typeof compat.freeDiskMb, 'number');
  assert.equal(compat.virtualizationSupported, true);
  assert.equal(compat.hardwareReady, true);
  assert.equal(compat.emulatorBinaryInstalled, false);
});

test('parseDevices handles multiple connected phones with device, unauthorized, and offline states', () => {
  const { parseDevices } = require('../electron/android-tools.cjs');
  const out = [
    'List of devices attached',
    'ZA2235ZZRN             device product:moto_g86 model:moto_g86_power_5G transport_id:1',
    'R58M123456             unauthorized usb:1-3 transport_id:2',
    'PIXEL99999             offline usb:1-4 transport_id:3'
  ].join('\n');
  const parsed = parseDevices(out);
  assert.equal(parsed.length, 3);
  assert.deepEqual(parsed.map(d => [d.serial, d.state]), [
    ['ZA2235ZZRN', 'device'],
    ['R58M123456', 'unauthorized'],
    ['PIXEL99999', 'offline']
  ]);
});

test('BuiltInSdkService keeps external Android SDK and Android Studio AVD folders completely untouched', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-ext-protect-'));
  try {
    const bundled = path.join(tmp, 'bundled');
    const managed = path.join(tmp, 'managed');
    const externalSdk = path.join(tmp, 'external-android-sdk');
    const studioAvd = path.join(tmp, '.android', 'avd', 'Pixel_7.avd');
    createFullOfflineBundle(bundled);

    fs.mkdirSync(path.join(externalSdk, 'platform-tools'), { recursive: true });
    fs.writeFileSync(path.join(externalSdk, 'platform-tools', 'adb.exe'), 'EXTERNAL-UNTOUCHED');
    fs.mkdirSync(studioAvd, { recursive: true });
    fs.writeFileSync(path.join(studioAvd, 'config.ini'), 'hw.ramSize=4096\n');

    const svc = new BuiltInSdkService({
      bundledToolsDir: bundled,
      managedRootDir: managed,
      env: { ANDROID_SDK_ROOT: externalSdk, ANDROID_HOME: externalSdk },
      platform: 'win32',
      home: tmp,
      allowExternalSupplemental: true,
      runFn: mockRun()
    });

    const st = await svc.initializeBundledSdk({ initAdb: false, verifyChecksums: true });
    assert.equal(st.ready, true);
    assert.equal(st.sdkPath, path.join(managed, 'android-sdk'));
    assert.equal(fs.readFileSync(path.join(externalSdk, 'platform-tools', 'adb.exe'), 'utf8'), 'EXTERNAL-UNTOUCHED');
    assert.equal(fs.readFileSync(path.join(studioAvd, 'config.ini'), 'utf8'), 'hw.ramSize=4096\n');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
