const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { sdkCandidates, findSdk, toolPaths, parseAvdList, parseDevices } = require('../electron/android-tools.cjs');

test('SDK candidates include ANDROID_SDK_ROOT and remove duplicates', () => {
  const result = sdkCandidates({ ANDROID_SDK_ROOT: 'C:/Android/Sdk', ANDROID_HOME: 'C:/Android/Sdk', LOCALAPPDATA: 'C:/Users/test/AppData/Local' }, 'win32', 'C:/Users/test');
  assert.equal(result[0], path.resolve('C:/Android/Sdk'));
  assert.equal(result.filter(x => x === path.resolve('C:/Android/Sdk')).length, 1);
});

test('findSdk returns a candidate only when platform-tools adb exists', () => {
  const sdk = path.resolve('/mock/android-sdk');
  const result = findSdk({ ANDROID_SDK_ROOT: sdk }, 'linux', '/home/test', candidate => candidate === path.join(sdk, 'platform-tools', 'adb'));
  assert.equal(result, sdk);
});

test('toolPaths builds Windows executable paths', () => {
  const paths = toolPaths('C:/Android/Sdk', 'win32');
  assert.match(paths.adb, /adb\.exe$/);
  assert.match(paths.emulator, /emulator\.exe$/);
});

test('parseAvdList removes headers and ignores unsafe lines', () => {
  assert.deepEqual(parseAvdList('Available Android Virtual Devices:\n    Pixel_8_API_35\n    Tablet-API_34\n    bad name with spaces\n'), ['Pixel_8_API_35', 'Tablet-API_34']);
});

test('parseDevices parses adb devices -l output', () => {
  const devices = parseDevices('List of devices attached\nemulator-5554 device product:sdk_gphone64_x86_64 model:Pixel_8\nR58M1234 unauthorized usb:1-2');
  assert.equal(devices.length, 2);
  assert.equal(devices[0].serial, 'emulator-5554');
  assert.equal(devices[1].state, 'unauthorized');
});

test('sdkCandidates prioritizes managedSdkDir and bundledSdkDir when provided', () => {
  const managed = path.resolve('/app-data/built-in-sdk/android-sdk');
  const bundled = path.resolve('/app/resources/android-sdk');
  const ext = path.resolve('C:/External/Android/Sdk');
  const result = sdkCandidates(
    { ANDROID_SDK_ROOT: ext, ANDROID_HOME: ext },
    'win32',
    'C:/Users/test',
    { managedSdkDir: managed, bundledSdkDir: bundled }
  );
  assert.equal(result[0], managed);
  assert.equal(result[1], bundled);
  assert.equal(result[2], ext);
});

test('scrcpyCandidates prioritizes built-in scrcpy directories ahead of PATH', () => {
  const { scrcpyCandidates } = require('../electron/android-tools.cjs');
  const managedSc = path.resolve('/app-data/built-in-sdk/scrcpy');
  const bundledSc = path.resolve('/app/resources/scrcpy');
  const pathSc = path.resolve('C:/OtherTools');
  const list = scrcpyCandidates({
    managedScrcpyDir: managedSc,
    bundledScrcpyDir: bundledSc,
    env: { PATH: pathSc },
    platform: 'win32'
  });
  assert.equal(list[0], path.join(managedSc, 'scrcpy.exe'));
  assert.equal(list[1], path.join(bundledSc, 'scrcpy.exe'));
  assert.equal(list[2], path.join(pathSc, 'scrcpy.exe'));
});

test('toolPaths resolves highest build-tools aapt and optional supplemental SDK tools', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-at-'));
  try {
    const primary = path.join(root, 'primary-sdk');
    const extra = path.join(root, 'extra-sdk');
    fs.mkdirSync(path.join(primary, 'platform-tools'), { recursive: true });
    fs.mkdirSync(path.join(extra, 'build-tools', '34.0.0'), { recursive: true });
    fs.mkdirSync(path.join(extra, 'build-tools', '35.0.1'), { recursive: true });
    fs.mkdirSync(path.join(extra, 'emulator'), { recursive: true });
    fs.writeFileSync(path.join(primary, 'platform-tools', 'adb.exe'), '');
    fs.writeFileSync(path.join(extra, 'emulator', 'emulator.exe'), '');
    fs.writeFileSync(path.join(extra, 'build-tools', '34.0.0', 'aapt.exe'), '');
    fs.writeFileSync(path.join(extra, 'build-tools', '35.0.1', 'aapt.exe'), '');

    const resolved = toolPaths(primary, 'win32', {
      supplementalSdk: extra,
      scrcpyExe: path.join(root, 'scrcpy', 'scrcpy.exe'),
      scrcpyServer: path.join(root, 'scrcpy', 'scrcpy-server')
    });
    assert.equal(resolved.adb, path.join(primary, 'platform-tools', 'adb.exe'));
    assert.equal(resolved.emulator, path.join(extra, 'emulator', 'emulator.exe'));
    assert.equal(resolved.aapt, path.join(extra, 'build-tools', '35.0.1', 'aapt.exe'));
    assert.equal(resolved.scrcpy, path.join(root, 'scrcpy', 'scrcpy.exe'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
