const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  DisplayEngine,
  buildDisplaySnapshot,
  resolveRefreshTarget,
  resolveEmulatorFpsTarget
} = require('../electron/display-engine.cjs');

test('buildDisplaySnapshot detects multi-monitor resolutions, DPI scaling, and 144/165 Hz refresh rates', () => {
  const snap = buildDisplaySnapshot([
    { id: 1, label: 'Laptop 144Hz', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.25, displayFrequency: 144 },
    { id: 2, label: 'External 165Hz', bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, scaleFactor: 1, displayFrequency: 165 }
  ], 1, 2);

  assert.equal(snap.displays.length, 2);
  assert.equal(snap.activeDisplay.id, 2);
  assert.equal(snap.primaryHz, 165);
  assert.equal(snap.displays[0].physicalWidth, 2400);
  assert.ok(snap.displays[0].availableModes.includes(144));
  assert.ok(!snap.displays[0].availableModes.includes(165));
  assert.ok(snap.displays[1].availableModes.includes(165));
});

test('resolveRefreshTarget picks highest mutually supported mode and rejects unsupported manual refresh rates', () => {
  const auto144 = resolveRefreshTarget('auto', { refreshHz: 144 });
  assert.equal(auto144.effectiveHz, 144);
  assert.equal(auto144.supported, true);

  const auto165 = resolveRefreshTarget('auto', { refreshHz: 165 });
  assert.equal(auto165.effectiveHz, 164); // Max requested is 164 Hz per spec

  assert.throws(
    () => resolveRefreshTarget(165, { refreshHz: 144 }),
    /exceeds active display refresh rate/i
  );
  assert.throws(
    () => resolveRefreshTarget(240, { refreshHz: 144 }),
    /Unsupported refresh rate mode/i
  );
});

test('resolveEmulatorFpsTarget supports 60/90/120 FPS targets and caps safely to display Hz', () => {
  const fps120On144 = resolveEmulatorFpsTarget(120, 144, 'performance');
  assert.equal(fps120On144.effectiveCapFps, 120);
  assert.equal(fps120On144.cappedByDisplay, false);

  const fps120On60 = resolveEmulatorFpsTarget(120, 60, 'balanced');
  assert.equal(fps120On60.effectiveCapFps, 60);
  assert.equal(fps120On60.cappedByDisplay, true);

  assert.throws(() => resolveEmulatorFpsTarget(144, 144), /must be auto, 60, 90, or 120/i);
});

test('DisplayEngine persists preferred monitor/refresh mode and reacts to monitor hotplug & window moves', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-disp-'));
  try {
    const prefsFile = path.join(tmp, 'display-prefs.json');
    const listeners = {};
    let winBounds = { x: 100, y: 100, width: 1200, height: 800 };
    const displays = [
      { id: 10, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, displayFrequency: 144 },
      { id: 20, bounds: { x: 1920, y: 0, width: 3840, height: 2160 }, scaleFactor: 1.5, displayFrequency: 60 }
    ];

    const fakeScreen = {
      getAllDisplays: () => displays,
      getPrimaryDisplay: () => displays[0],
      getDisplayMatching: b => (b.x >= 1920 ? displays[1] : displays[0]),
      on: (ev, fn) => { listeners[ev] = fn; },
      removeListener: (ev) => { delete listeners[ev]; }
    };

    const emitted = [];
    const engine = new DisplayEngine({
      prefsFile,
      screen: fakeScreen,
      getWindow: () => ({ isDestroyed: () => false, getBounds: () => winBounds }),
      onDisplayChanged: snap => emitted.push(snap)
    });
    engine.attachListeners();

    assert.equal(engine.getInfo().activeDisplay.refreshHz, 144);
    engine.setPreferences({ preferredDisplayId: 10, refreshMode: 120, emulatorFpsMode: 90 });

    // Move window to 4K 60Hz second monitor -> automatically re-evaluates & falls back to 60Hz safely
    winBounds = { x: 2000, y: 50, width: 1200, height: 800 };
    const movedSnap = engine.emitSnapshot();
    assert.equal(movedSnap.activeDisplay.id, 20);
    assert.equal(movedSnap.refreshConfig.effectiveHz, 60);
    assert.equal(emitted.length, 1);

    // Reload from disk -> remembers preferences
    const engine2 = new DisplayEngine({ prefsFile, screen: fakeScreen });
    assert.equal(engine2.prefs.preferredDisplayId, 10);
    assert.equal(engine2.prefs.emulatorFpsMode, 90);
    engine.dispose();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
