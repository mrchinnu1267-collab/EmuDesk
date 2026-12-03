const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  KeymapStore,
  createDefaultProfiles,
  sanitizeControl,
  sanitizeProfile,
  computeJoystickPoint,
  interpolatePoints,
  computeAimStep
} = require('../electron/keymap-engine.cjs');

test('createDefaultProfiles includes Free Fire HUD, FPS, and MOBA presets with valid controls', () => {
  const presets = createDefaultProfiles();
  assert.equal(presets.length, 3);
  assert.equal(presets[0].id, 'preset-freefire-hud');
  assert.equal(presets[1].id, 'preset-fps-shooter');
  const ffAim = presets[0].controls.find(c => c.type === 'aim');
  assert.ok(ffAim);
  assert.equal(ffAim.fireKey, 'MouseLeft');
  assert.equal(ffAim.scopeKey, 'MouseRight');
  assert.equal(ffAim.freeLookKey, 'AltLeft');
  assert.equal(ffAim.fireHoldMode, 'hold');
  assert.equal(ffAim.scopeHoldMode, 'hold');
  assert.ok(presets[0].controls.some(c => c.type === 'joystick'));
  assert.ok(presets[2].controls.some(c => c.type === 'crazyTap'));
});

test('sanitizeControl clamps coordinates and sanitizes all control types', () => {
  const tap = sanitizeControl({ type: 'tap', x: 1.5, y: -0.2, key: 'Space', holdMode: 'instant' });
  assert.equal(tap.x, 1);
  assert.equal(tap.y, 0);
  assert.equal(tap.holdMode, 'instant');

  const crazy = sanitizeControl({ type: 'crazyTap', cps: 99, key: 'KeyF' });
  assert.equal(crazy.cps, 30);

  const macro = sanitizeControl({
    type: 'macro',
    key: 'KeyM',
    steps: [
      { action: 'tap', x: 0.2, y: 0.3 },
      { action: 'sleep', ms: 5 },
      { action: 'swipe', x: 0.1, y: 0.2, endX: 0.9, endY: 0.2, duration: 9999 }
    ]
  });
  assert.equal(macro.steps.length, 3);
  assert.equal(macro.steps[1].ms, 20);
  assert.equal(macro.steps[2].duration, 3000);
});

test('sanitizeProfile rejects invalid package names and preserves valid ones', () => {
  const valid = sanitizeProfile({ name: 'Game', packageName: 'com.example.game', controls: [] });
  assert.equal(valid.packageName, 'com.example.game');

  const invalid = sanitizeProfile({ name: 'Game', packageName: 'not a package!', controls: [] });
  assert.equal(invalid.packageName, '');
});

test('KeymapStore persists, updates, deletes, and resets profiles', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-keymap-test-'));
  try {
    const store = new KeymapStore(path.join(tmpDir, 'profiles.json'));
    const initial = store.load();
    assert.equal(initial.length, 3);

    const { profile, profiles } = store.upsert({
      id: 'custom-1',
      name: 'My Custom Game',
      packageName: 'com.demo.fps',
      controls: [{ id: 'c1', type: 'tap', label: 'Fire', key: 'KeyJ', x: 0.8, y: 0.8 }]
    });
    assert.equal(profile.name, 'My Custom Game');
    assert.equal(profiles.length, 4);

    const reloaded = store.load();
    assert.equal(reloaded[0].id, 'custom-1');

    const afterDelete = store.remove('custom-1');
    assert.equal(afterDelete.length, 3);

    const afterReset = store.resetDefaults();
    assert.equal(afterReset.length, 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('computeJoystickPoint projects 8-way directions onto radius and clamps to screen', () => {
  const north = computeJoystickPoint(200, 500, 100, { up: true, down: false, left: false, right: false }, 1080, 1920);
  assert.deepEqual(north, { x: 200, y: 400 });

  const ne = computeJoystickPoint(200, 500, 100, { up: true, down: false, left: false, right: true }, 1080, 1920);
  assert.equal(ne.x, 271);
  assert.equal(ne.y, 429);

  const clamped = computeJoystickPoint(20, 20, 100, { up: true, down: false, left: true, right: false }, 1080, 1920);
  assert.deepEqual(clamped, { x: 0, y: 0 });
});

test('interpolatePoints produces smooth intermediate touch points', () => {
  const pts = interpolatePoints(100, 100, 200, 300, 4);
  assert.equal(pts.length, 4);
  assert.deepEqual(pts[0], { x: 125, y: 150 });
  assert.deepEqual(pts[3], { x: 200, y: 300 });
});

test('computeAimStep accumulates subpixel deltas, supports invertY, and flags recenter at edge', () => {
  const subpixel = computeAimStep(
    { currentX: 500, currentY: 500, accumX: 0.2, accumY: 0.1 },
    0.4,
    0.4,
    { sensitivityX: 1, sensitivityY: 1, invertY: false, anchorX: 500, anchorY: 500, lookRadiusPx: 150, autoRecenter: true },
    1080,
    1920
  );
  assert.equal(subpixel.moved, false);
  assert.ok(Math.abs(subpixel.accumX - 0.6) < 1e-6);

  const edge = computeAimStep(
    { currentX: 640, currentY: 500, accumX: 0, accumY: 0 },
    20,
    10,
    { sensitivityX: 1, sensitivityY: 1, invertY: true, anchorX: 500, anchorY: 500, lookRadiusPx: 150, autoRecenter: true },
    1080,
    1920
  );
  assert.equal(edge.moved, true);
  assert.equal(edge.x, 660);
  assert.equal(edge.y, 490);
  assert.equal(edge.needsRecenter, true);
});

test('KeymapStore keeps Free Fire aim anchor safely in right-half camera zone', () => {
  const presets = createDefaultProfiles();
  const ff = presets.find(p => p.id === 'preset-freefire-hud');
  const aim = ff.controls.find(c => c.id === 'ff-aim');
  assert.ok(aim.x >= 0.65);
  assert.ok(aim.x - aim.lookRadius >= 0.52);
});
