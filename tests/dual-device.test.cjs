const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DEVICE_TYPES, buildDualDeviceSnapshot } = require('../electron/dual-device.cjs');

test('buildDualDeviceSnapshot keeps physical USB and built-in virtual Android independent', () => {
  const snap = buildDualDeviceSnapshot({
    physicalDevices: [{ serial: 'ZA2235ZZRN', state: 'device' }],
    activePhysicalSerial: 'ZA2235ZZRN',
    physicalMirroring: true,
    virtualInstances: [
      { id: 'studio-Pixel_7', source: 'android-studio', state: 'stopped' },
      { id: 'virt-mxq5r4w6-ovjp', source: 'managed', avdName: 'emudesk_virt-mxq5r4w6-ovjp', state: 'running', adbSerial: 'emulator-5650' }
    ],
    activeVirtualId: 'virt-mxq5r4w6-ovjp',
    activeTargetType: DEVICE_TYPES.VIRTUAL,
    internetOnline: false
  });

  assert.equal(snap.internetOnline, false);
  assert.equal(snap.offlinePhysicalReady, true);
  assert.equal(snap.activeTargetType, 'BUILT_IN_VIRTUAL_ANDROID');
  assert.equal(snap.physical.deviceType, 'PHYSICAL_USB_ANDROID');
  assert.equal(snap.physical.deviceId, 'ZA2235ZZRN');
  assert.equal(snap.physical.connected, true);
  assert.equal(snap.physical.mirroring, true);
  assert.equal(snap.virtual.deviceType, 'BUILT_IN_VIRTUAL_ANDROID');
  assert.equal(snap.virtual.deviceId, 'virt-mxq5r4w6-ovjp');
  assert.equal(snap.virtual.adbSerial, 'emulator-5650');
  assert.equal(snap.virtual.running, true);
  assert.equal(snap.virtual.instanceCount, 1);
});

test('Live Screen Mirroring integrates Built-in Virtual Android alongside Physical Android independently', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.jsx'), 'utf8');
  const canvasSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'StreamCanvas.jsx'), 'utf8');
  assert.equal(mainSrc.includes('Built-in Virtual Android'), true);
  assert.equal(mainSrc.includes('Physical Android'), true);
  assert.equal(mainSrc.includes('mirroringDevicesRef'), true);
  assert.equal(mainSrc.includes('h264Start'), true);
  assert.equal(canvasSrc.includes('isVirtual = false'), true);
  assert.equal(canvasSrc.includes('droppedFrames'), true);
  assert.equal(canvasSrc.includes('renderMs'), true);
});

test('VirtualInputEngine translates Android keycodes to Evdev and handles keyup cleanly', async () => {
  const { VirtualInputEngine, ANDROID_TO_EVDEV } = require('../electron/virtual-engine/input-adapter.cjs');
  const sent = [];
  const engine = new VirtualInputEngine({
    getGrpcClient: () => ({
      sendKey: async evt => sent.push(evt)
    })
  });
  assert.equal(ANDROID_TO_EVDEV[66], 28); // Enter
  assert.equal(ANDROID_TO_EVDEV[67], 14); // Backspace
  assert.equal(ANDROID_TO_EVDEV[19], 103); // ArrowUp
  await engine.keyEvent('inst-1', 'keydown', 66, 'Enter');
  await engine.keyEvent('inst-1', 'keyup', 66, 'Enter');
  await engine.keyEvent('inst-1', 1, 51, 'w');
  assert.deepEqual(sent.map(s => [s.codeType, s.eventType, s.keyCode]), [
    ['Evdev', 'keydown', 28],
    ['Evdev', 'keyup', 28],
    ['Evdev', 'keyup', 17]
  ]);
});

test('src/main.jsx routedApi provides all KeymapRuntime touch/tap/swipe methods for Play mode', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.jsx'), 'utf8');
  for (const method of ['keymapTouchDown:', 'keymapTouchMove:', 'keymapTouchUp:', 'keymapTap:', 'keymapSwipe:']) {
    assert.equal(mainSrc.includes(method), true, `Missing ${method} in routedApi`);
  }
  assert.equal(mainSrc.includes('onWindowKeyDown'), true);
});
