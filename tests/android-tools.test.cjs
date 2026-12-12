const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { sdkCandidates, findSdk, toolPaths, parseAvdList, parseDevices } = require('../electron/android-tools.cjs');

test('SDK candidates include ANDROID_SDK_ROOT and remove duplicates', () => {
  const result = sdkCandidates({ ANDROID_SDK_ROOT: 'C:/Android/Sdk', ANDROID_HOME: 'C:/Android/Sdk', LOCALAPPDATA: 'C:/Users/test/AppData/Local' }, 'win32', 'C:/Users/test');
  assert.equal(result[0], path.resolve('C:/Android/Sdk'));
  assert.equal(result.filter(x => x === path.resolve('C:/Android/Sdk')).length, 1);
});

test('SDK candidates include bundled inbuilt android-sdk paths', () => {
  const result = sdkCandidates({}, 'win32', 'C:/Users/test', 'C:/Program Files/EmuDesk/resources');
  assert.ok(result.includes(path.resolve('C:/Program Files/EmuDesk/resources/tools/android-sdk')));
  assert.ok(result.includes(path.resolve(__dirname, '..', 'resources', 'android-sdk')));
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

test('parseDevices ignores first-run adb daemon startup lines', () => {
  const output = [
    '* daemon not running; starting now at tcp:5037',
    '* daemon started successfully',
    'List of devices attached',
    'R58M1234        device product:q5q model:SM_F946B',
    '192.168.1.40:5555 device'
  ].join('\n');
  const devices = parseDevices(output);
  assert.equal(devices.length, 2);
  assert.equal(devices[0].serial, 'R58M1234');
  assert.equal(devices[0].state, 'device');
  assert.equal(devices[1].serial, '192.168.1.40:5555');
});
