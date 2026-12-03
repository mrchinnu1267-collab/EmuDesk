const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  getEmulatorProfileArgs,
  getHostMetrics,
  parseMeminfo,
  parseLoadAvg,
  parseDisplayRefresh,
  parseBatteryMetrics,
  parseOpenglVersion
} = require('../electron/performance.cjs');
const { listInstalledSystemImages, toolPaths } = require('../electron/android-tools.cjs');

test('getEmulatorProfileArgs returns expected flags per profile', () => {
  assert.deepEqual(getEmulatorProfileArgs('balanced'), []);
  assert.deepEqual(getEmulatorProfileArgs('performance'), ['-gpu', 'host', '-cores', '4', '-memory', '4096']);
  assert.deepEqual(getEmulatorProfileArgs('lowMemory'), ['-gpu', 'auto', '-cores', '2', '-memory', '2048']);
});

test('getHostMetrics returns valid CPU and RAM numbers', () => {
  const host = getHostMetrics();
  assert.ok(host.cpuCores > 0);
  assert.ok(host.totalRamMb > 0);
  assert.ok(host.ramUsedPct >= 0 && host.ramUsedPct <= 100);
});

test('parseMeminfo, parseLoadAvg, parseDisplayRefresh, parseBatteryMetrics, and parseOpenglVersion parse Android telemetry', () => {
  const mem = parseMeminfo('MemTotal:        7570520 kB\nMemFree:          316344 kB\nMemAvailable:    3179796 kB\n');
  assert.equal(mem.totalRamMb, 7393);
  assert.equal(mem.availableRamMb, 3105);
  assert.equal(mem.usedRamPct, 58);

  const load = parseLoadAvg('16.94 17.49 15.69 1/5584 8457');
  assert.deepEqual(load, { one: 16.94, five: 17.49, fifteen: 15.69 });

  const display = parseDisplayRefresh('renderFrameRate 90.0, supportedRefreshRates [120.00001, 90.0, 60.0]');
  assert.equal(display.activeHz, 90);
  assert.deepEqual(display.supportedHz, [60, 90, 120]);

  const battery = parseBatteryMetrics('level: 84\ntemperature: 325\n');
  assert.deepEqual(battery, { batteryLevel: 84, batteryTempC: 32.5 });

  assert.equal(parseOpenglVersion('196610'), 'OpenGL ES 3.2');
});

test('listInstalledSystemImages discovers system-images packages and toolPaths finds avdmanager', () => {
  const tmpSdk = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-sdk-test-'));
  try {
    fs.mkdirSync(path.join(tmpSdk, 'system-images', 'android-37.0', 'google_apis_playstore', 'x86_64'), { recursive: true });
    fs.mkdirSync(path.join(tmpSdk, 'cmdline-tools', 'latest', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(tmpSdk, 'cmdline-tools', 'latest', 'bin', 'avdmanager.bat'), '');

    const images = listInstalledSystemImages(tmpSdk);
    assert.equal(images.length, 1);
    assert.equal(images[0].packageName, 'system-images;android-37.0;google_apis_playstore;x86_64');

    const paths = toolPaths(tmpSdk, 'win32');
    assert.match(paths.avdmanager, /avdmanager\.bat$/);
  } finally {
    fs.rmSync(tmpSdk, { recursive: true, force: true });
  }
});
