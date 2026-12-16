import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import { KeymapRuntime } from '../src/keymap/runtime.js';
import { createControl, createDefaultGamepadConfig } from '../src/keymap/presets.js';
import { VirtualGamepadController, applyStickCalibration, validateGamepadMapping } from '../src/virtual/gamepadController.js';
import { findMatchingControlProfile, resolveLaunchProfileSelection } from '../src/virtual/profileMatcher.js';

const require = createRequire(import.meta.url);
const { KeymapStore, createDefaultProfiles, sanitizeControl, sanitizeProfile } = require('../electron/keymap-engine.cjs');

function createRuntimeHarness(profile) {
  const calls = [];
  const api = {
    keymapTouchDown: async (serial, x, y, legacy, pid) => calls.push(['down', pid, x, y]),
    keymapTouchMove: async (serial, x, y, legacy, pid) => calls.push(['move', pid, x, y]),
    keymapTouchUp: async (serial, x, y, legacy, pid) => calls.push(['up', pid, x, y]),
    keymapTap: async (serial, x, y, pid) => calls.push(['tap', pid, x, y]),
    keymapSwipe: async (serial, x1, y1, x2, y2, dur) => calls.push(['swipe', x1, y1, x2, y2, dur]),
    keyEvent: async (serial, action, keycode, key) => calls.push(['key', action, keycode, key])
  };
  const runtime = new KeymapRuntime({
    api,
    getSerial: () => 'virt-1',
    getScreenSize: () => ({ width: 1000, height: 1000 }),
    getProfile: () => profile,
    getLegacyFallback: () => false,
    getPointerLockElement: () => null
  });
  return { runtime, calls };
}

test('Phase 3 schema sanitizes dpad, skill, and gamepad configs cleanly and persists them', () => {
  const dpad = sanitizeControl({
    type: 'dpad',
    x: 0.2,
    y: 0.7,
    radius: 0.12,
    diagonal: false,
    upKey: 'ArrowUp',
    downKey: 'ArrowDown',
    leftKey: 'ArrowLeft',
    rightKey: 'ArrowRight'
  });
  assert.equal(dpad.type, 'dpad');
  assert.equal(dpad.diagonal, false);

  const skill = sanitizeControl({
    type: 'skill',
    key: 'KeyQ',
    cancelKey: 'Escape',
    x: 0.85,
    y: 0.78,
    radius: 0.15,
    sensitivity: 2.0,
    activationMode: 'hold'
  });
  assert.equal(skill.type, 'skill');
  assert.equal(skill.sensitivity, 2);

  const profile = sanitizeProfile({
    id: 'moba-test',
    name: 'MOBA Gamepad Profile',
    packageName: 'com.moba.game',
    controls: [dpad, skill],
    gamepad: {
      ...createDefaultGamepadConfig(),
      deadZone: 0.2,
      buttonMappings: [
        { buttonIndex: 0, action: 'tap', x: 0.85, y: 0.8, holdMode: 'hold' },
        { buttonIndex: 99, action: 'tap', x: 0.5, y: 0.5 }, // clamped cleanly or rejected if null
        { buttonIndex: null, action: 'tap', x: 0.5, y: 0.5 }
      ]
    }
  });
  assert.equal(profile.gamepad.deadZone, 0.2);
  assert.equal(profile.gamepad.buttonMappings.length, 2);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-p3-store-'));
  try {
    const store = new KeymapStore(path.join(tmpDir, 'profiles.json'));
    store.upsert(profile);
    const reloaded = store.load().find(p => p.id === 'moba-test');
    assert.ok(reloaded);
    assert.equal(reloaded.controls.length, 2);
    assert.equal(reloaded.gamepad.deadZone, 0.2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Dedicated D-Pad supports 8-way diagonals, 4-way cardinal lock, simultaneous keys, and releaseAll', async () => {
  const noop = extra => ({ preventDefault: () => {}, ...extra });

  // 1. Diagonal enabled (8-way)
  const dpad8 = createControl('dpad', 0.2, 0.8);
  dpad8.radius = 0.1; // 100px radius on 1000x1000
  dpad8.steps = 1;
  dpad8.diagonal = true;
  const h8 = createRuntimeHarness({ id: 'p-d8', controls: [dpad8] });

  assert.equal(h8.runtime.handleKeyDown(noop({ code: 'ArrowUp' })), true);
  assert.equal(h8.runtime.handleKeyDown(noop({ code: 'ArrowRight' })), true);
  await new Promise(r => setTimeout(r, 15));

  const diagMove = [...h8.calls].reverse().find(c => c[0] === 'move' && c[1] === 10);
  assert.ok(diagMove);
  // Up + Right diagonal on 100px radius -> ~271, ~729
  assert.ok(diagMove[2] > 250 && diagMove[3] < 750);

  h8.runtime.releaseAll();
  await new Promise(r => setTimeout(r, 15));
  assert.ok(h8.calls.some(c => c[0] === 'up' && c[1] === 10));

  // 2. Diagonal disabled (cardinal only)
  const dpad4 = { ...dpad8, id: 'dpad-4', diagonal: false };
  const h4 = createRuntimeHarness({ id: 'p-d4', controls: [dpad4] });
  assert.equal(h4.runtime.handleKeyDown(noop({ code: 'ArrowUp' })), true);
  assert.equal(h4.runtime.handleKeyDown(noop({ code: 'ArrowRight' })), true);
  await new Promise(r => setTimeout(r, 15));

  const cardinalMove = [...h4.calls].reverse().find(c => c[0] === 'move' && c[1] === 10);
  assert.deepEqual(cardinalMove, ['move', 10, 300, 800]); // Strictly right (most recent key)

  // Releasing ArrowRight reverts cleanly back to held ArrowUp
  assert.equal(h4.runtime.handleKeyUp(noop({ code: 'ArrowRight' })), true);
  await new Promise(r => setTimeout(r, 15));
  const revertedMove = [...h4.calls].reverse().find(c => c[0] === 'move' && c[1] === 10);
  assert.deepEqual(revertedMove, ['move', 10, 200, 700]);
});

test('MOBA Skill control supports hold -> mouse aim -> release cast, cancel key, and quick mode', async () => {
  const noop = extra => ({ preventDefault: () => {}, ...extra });
  const skill = createControl('skill', 0.8, 0.8);
  skill.radius = 0.12; // 120px cast radius
  skill.sensitivity = 1.5;
  skill.key = 'KeyQ';
  skill.cancelKey = 'Escape';
  skill.activationMode = 'hold';

  const quickSkill = { ...createControl('skill', 0.9, 0.7), id: 'sk-quick', key: 'KeyE', activationMode: 'quick' };

  const { runtime, calls } = createRuntimeHarness({ id: 'p-moba', controls: [skill, quickSkill] });

  // Cursor anchored at (500, 500) before holding skill key
  runtime.handleMouseMove({ clientX: 500, clientY: 500 });
  assert.equal(runtime.handleKeyDown(noop({ code: 'KeyQ' })), true);
  assert.deepEqual(calls[0], ['down', 11, 800, 800]);

  // Move mouse down-right by (+60, -40) -> scaled by 1.5 = (+90, -60) inside 120px radius
  runtime.handleMouseMove({ clientX: 560, clientY: 460 });
  const aimMove = calls.find(c => c[0] === 'move' && c[1] === 11);
  assert.deepEqual(aimMove, ['move', 11, 890, 740]);

  // Release KeyQ -> casts at aimed position (890, 740)
  assert.equal(runtime.handleKeyUp(noop({ code: 'KeyQ' })), true);
  const castUp = calls.find(c => c[0] === 'up' && c[1] === 11);
  assert.deepEqual(castUp, ['up', 11, 890, 740]);

  // Cancel test: hold KeyQ, aim away, then press Escape
  calls.length = 0;
  runtime.handleMouseMove({ clientX: 500, clientY: 500 });
  assert.equal(runtime.handleKeyDown(noop({ code: 'KeyQ' })), true);
  runtime.handleMouseMove({ clientX: 550, clientY: 500 });
  assert.equal(runtime.handleKeyDown(noop({ code: 'Escape' })), true);
  await new Promise(r => setTimeout(r, 10));
  assert.ok(calls.some(c => c[0] === 'up' && c[1] === 11 && c[2] === 800 && c[3] === 800));
  assert.equal(runtime.handleKeyUp(noop({ code: 'KeyQ' })), true);

  // Quick-cast test
  calls.length = 0;
  assert.equal(runtime.handleKeyDown(noop({ code: 'KeyE' })), true);
  assert.deepEqual(calls[0], ['tap', 12, 900, 700]);
});

test('VirtualGamepadController (Mocked HTML5 Gamepad API) handles connect/disconnect, dead-zone, calibration, sticks, and buttons', async () => {
  const listeners = new Map();
  const mockWindow = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name)
  };
  let connectedPad = null;
  const mockNav = {
    getGamepads: () => (connectedPad ? [connectedPad] : [])
  };

  const calls = [];
  const statuses = [];
  const profile = {
    id: 'gp-prof',
    gamepad: {
      ...createDefaultGamepadConfig(),
      deadZone: 0.15,
      stickX: 0.2,
      stickY: 0.8,
      stickRadius: 0.1,
      buttonMappings: [
        { buttonIndex: 0, action: 'tap', x: 0.9, y: 0.7, holdMode: 'hold', label: 'A' },
        { buttonIndex: 9, action: 'key', key: 'Escape', label: 'Start' }
      ]
    }
  };

  const gp = new VirtualGamepadController({
    api: {
      keymapTouchDown: async (s, x, y, l, pid) => calls.push(['down', pid, x, y]),
      keymapTouchMove: async (s, x, y, l, pid) => calls.push(['move', pid, x, y]),
      keymapTouchUp: async (s, x, y, l, pid) => calls.push(['up', pid, x, y]),
      keymapTap: async (s, x, y, pid) => calls.push(['tap', pid, x, y]),
      keyEvent: async (s, action, code, key) => calls.push(['key', action, code, key])
    },
    getSerial: () => 'virt-gp',
    getScreenSize: () => ({ width: 1000, height: 1000 }),
    getProfile: () => profile,
    onStatusChange: st => statuses.push(st),
    navigatorObj: mockNav,
    windowObj: mockWindow,
    raf: () => 1,
    cancelRaf: () => {}
  });

  gp.start();
  assert.equal(statuses.at(-1).connected, false);

  // Connect controller with tiny resting drift (0.08 < deadZone 0.15)
  connectedPad = {
    id: 'Xbox Wireless Controller (Mock)',
    index: 0,
    connected: true,
    mapping: 'standard',
    axes: [0.08, -0.05, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }))
  };
  listeners.get('gamepadconnected')?.({ gamepad: connectedPad });
  assert.equal(statuses.at(-1).connected, true);
  assert.equal(statuses.at(-1).id, 'Xbox Wireless Controller (Mock)');

  // Calibration captures resting drift cleanly
  const offsets = gp.calibrateCurrentCenter();
  assert.equal(offsets.lx, 0.08);
  assert.equal(offsets.ly, -0.05);

  // Dead-zone check: zero touches dispatched while inside dead-zone
  gp.pollFrame();
  assert.equal(calls.length, 0);

  // Move left stick full right + press A button (tap) + Start button (Android key)
  connectedPad.axes = [0.95, 0, 0.5, 0];
  connectedPad.buttons[0] = { pressed: true, value: 1 };
  connectedPad.buttons[9] = { pressed: true, value: 1 };
  gp.pollFrame();
  await new Promise(r => setTimeout(r, 15));

  assert.ok(calls.some(c => c[0] === 'down' && c[1] === 13)); // Left stick
  assert.ok(calls.some(c => c[0] === 'move' && c[1] === 13 && c[2] > 270));
  assert.ok(calls.some(c => c[0] === 'down' && c[1] === 14)); // Right stick aim
  assert.ok(calls.some(c => c[0] === 'down' && c[1] === 15 && c[2] === 900 && c[3] === 700)); // Button A hold
  assert.ok(calls.some(c => c[0] === 'key' && c[1] === 0 && c[3] === 'Escape')); // Start key down

  // Disconnect releases everything cleanly
  calls.length = 0;
  connectedPad = null;
  listeners.get('gamepaddisconnected')?.({});
  await new Promise(r => setTimeout(r, 15));
  assert.equal(statuses.at(-1).connected, false);
  assert.ok(calls.some(c => c[0] === 'up' && c[1] === 13));
  assert.ok(calls.some(c => c[0] === 'up' && c[1] === 14));
  assert.ok(calls.some(c => c[0] === 'up' && c[1] === 15));
  assert.ok(calls.some(c => c[0] === 'key' && c[1] === 1 && c[3] === 'Escape'));

  // Radial dead-zone math sanity & invalid button mapping validation
  assert.equal(applyStickCalibration(0.1, 0.05, 0, 0, 0.15).active, false);
  assert.equal(applyStickCalibration(0.9, 0, 0, 0, 0.15).active, true);
  assert.equal(validateGamepadMapping({ buttonIndex: 20, action: 'tap' }), null);
  assert.equal(validateGamepadMapping({ buttonIndex: 0, action: 'key', key: 'UNKNOWN_KEY' }), null);

  gp.stop();
  assert.equal(listeners.size, 0);
});

test('Automatic profile selection matches Free Fire India, honors manual overrides, and isolates games', () => {
  const profiles = createDefaultProfiles();
  const customMoba = {
    id: 'custom-moba-1',
    name: 'My MOBA Profile',
    packageName: '',
    controls: []
  };
  const customFreeFire = {
    id: 'custom-ff-india',
    name: 'Free Fire Pro Override',
    packageName: 'com.garena.game.ffi',
    controls: []
  };
  const all = [...profiles, customMoba, customFreeFire];

  // Exact match for Free Fire India
  const ffSel = resolveLaunchProfileSelection('com.garena.game.ffi', all, { currentProfile: profiles[1] });
  assert.equal(ffSel.matched, true);
  assert.equal(ffSel.profile.id, 'custom-ff-india');
  assert.equal(ffSel.mode, 'play');

  // Alias match when only default preset-freefire-hud exists
  const aliasSel = resolveLaunchProfileSelection('com.garena.game.ffi', profiles);
  assert.equal(aliasSel.matched, true);
  assert.equal(aliasSel.profile.id, 'preset-freefire-hud');

  // Manual override preserved for specific package
  const manualSel = findMatchingControlProfile('com.mobile.legends', all, {
    'com.mobile.legends': 'custom-moba-1'
  });
  assert.equal(manualSel.id, 'custom-moba-1');

  // Cross-game isolation: launching an unmapped game disables Free Fire's bound HUD instead of leaking it
  const isolatedSel = resolveLaunchProfileSelection('com.other.unmappedgame', all, {
    currentProfile: customFreeFire
  });
  assert.equal(isolatedSel.matched, false);
  assert.equal(isolatedSel.mode, 'off');
  assert.notEqual(isolatedSel.profile?.id, 'custom-ff-india');

  // Cross-game manual override check: never reuse Free Fire's bound layout for another game
  const crossOverride = findMatchingControlProfile('com.other.unmappedgame', all, {
    'com.other.unmappedgame': 'custom-ff-india'
  });
  assert.equal(crossOverride, null);
});
