import test from 'node:test';
import assert from 'node:assert/strict';
import { KeymapRuntime } from '../src/keymap/runtime.js';

function createHarness() {
  const calls = [];
  const profile = {
    id: 'test-ff',
    controls: [
      {
        id: 'ff-aim',
        type: 'aim',
        x: 0.68,
        y: 0.45,
        toggleKey: 'Backquote',
        fireKey: 'MouseLeft',
        fireX: 0.73,
        fireY: 0.76,
        fireHoldMode: 'hold',
        scopeKey: 'MouseRight',
        scopeX: 0.94,
        scopeY: 0.49,
        scopeHoldMode: 'hold',
        freeLookKey: 'AltLeft',
        freeLookX: 0.69,
        freeLookY: 0.43,
        sensitivityX: 1,
        sensitivityY: 1,
        invertY: false,
        lookRadius: 0.16,
        autoRecenter: true
      }
    ]
  };

  const api = {
    keymapTouchDown: async (serial, x, y, legacy, pid, w, h) => calls.push(['down', pid, x, y]),
    keymapTouchMove: async (serial, x, y, legacy, pid, w, h) => calls.push(['move', pid, x, y]),
    keymapTouchUp: async (serial, x, y, legacy, pid, w, h) => calls.push(['up', pid, x, y]),
    keymapTap: async (serial, x, y, pid) => calls.push(['tap', pid, x, y])
  };

  const fakeTarget = { requestPointerLock: () => {} };
  const runtime = new KeymapRuntime({
    api,
    getSerial: () => 'TEST-DEVICE',
    getScreenSize: () => ({ width: 1280, height: 576 }),
    getProfile: () => profile,
    getLegacyFallback: () => false,
    getPointerLockElement: () => fakeTarget
  });

  return { runtime, calls };
}

test('Fire button drags 1:1 with mouse movement while held and releases at dragged point', () => {
  const { runtime, calls } = createHarness();
  const noopEvent = extra => ({ preventDefault: () => {}, ...extra });

  // Lock camera aim with Backquote
  assert.equal(runtime.handleKeyDown(noopEvent({ code: 'Backquote' })), true);
  // Press Left Mouse Button to Fire
  assert.equal(runtime.handleMouseDown(noopEvent({ button: 0 })), true);

  // Move mouse up & right (drag headshot / tracking)
  runtime.handleMouseMove({ movementX: 12, movementY: -25 });
  // Release Left Mouse Button
  assert.equal(runtime.handleMouseUp(noopEvent({ button: 0 })), true);

  const fireDown = calls.find(c => c[0] === 'down' && c[1] === 5);
  const fireMove = calls.find(c => c[0] === 'move' && c[1] === 5);
  const fireUp = calls.find(c => c[0] === 'up' && c[1] === 5);

  assert.ok(fireDown);
  assert.deepEqual(fireMove, ['move', 5, fireDown[2] + 12, fireDown[3] - 25]);
  assert.deepEqual(fireUp, ['up', 5, fireDown[2] + 12, fireDown[3] - 25]);
  // Ensure camera aim pointer (2) did not fight Fire pointer (5) while firing
  assert.equal(calls.some(c => c[1] === 2), false);
});

test('Free Look pans on pointer 3 inside right-half zone and lifts cleanly on AltLeft keyup', () => {
  const { runtime, calls } = createHarness();
  const noopEvent = extra => ({ preventDefault: () => {}, ...extra });

  assert.equal(runtime.handleKeyDown(noopEvent({ code: 'AltLeft', altKey: true })), true);
  runtime.handleMouseMove({ movementX: -20, movementY: 10 });
  assert.equal(runtime.handleKeyUp(noopEvent({ code: 'AltLeft', altKey: false })), true);

  const flDown = calls.find(c => c[0] === 'down' && c[1] === 3);
  const flMove = calls.find(c => c[0] === 'move' && c[1] === 3);
  const flUp = calls.find(c => c[0] === 'up' && c[1] === 3);

  assert.ok(flDown);
  assert.ok(flMove);
  assert.ok(flMove[2] >= Math.round(1280 * 0.52));
  assert.deepEqual(flUp, ['up', 3, flMove[2], flMove[3]]);
});

test('Holding Fire and dragging past lookRadius or holding Scope chord never drops Fire pointer 5', () => {
  const { runtime, calls } = createHarness();
  const noopEvent = extra => ({ preventDefault: () => {}, ...extra });

  assert.equal(runtime.handleKeyDown(noopEvent({ code: 'Backquote' })), true);
  // Press Left Mouse (Fire) then chord Right Mouse (Scope) simultaneously
  assert.equal(runtime.handleMouseDown(noopEvent({ button: 0 })), true);
  assert.equal(runtime.handleMouseDown(noopEvent({ button: 2 })), true);

  // Drag Fire far beyond lookRadius (0.16 * 576 = 92px) across multiple moves
  for (let i = 0; i < 12; i++) {
    runtime.handleMouseMove({ movementX: 25, movementY: -25 });
  }

  // Must NOT send any pointer-5 touchUp before actual MouseLeft release
  assert.equal(calls.some(c => c[0] === 'up' && c[1] === 5), false);
  // Scope (pointer 4) pressed independently alongside Fire
  assert.ok(calls.some(c => c[0] === 'down' && c[1] === 4));

  // Release Scope first, then release Fire
  assert.equal(runtime.handleMouseUp(noopEvent({ button: 2 })), true);
  assert.equal(calls.some(c => c[0] === 'up' && c[1] === 5), false);
  assert.equal(runtime.handleMouseUp(noopEvent({ button: 0 })), true);

  const fireUps = calls.filter(c => c[0] === 'up' && c[1] === 5);
  assert.equal(fireUps.length, 1);
  // Clamped safely inside right-half zone
  assert.ok(fireUps[0][2] >= Math.round(1280 * 0.52) && fireUps[0][2] < 1280);
});

test('Free Look rAF interpolation preserves 100% mouse displacement smoothly across frames', () => {
  const { runtime, calls } = createHarness();
  const noopEvent = extra => ({ preventDefault: () => {}, ...extra });

  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const queued = [];
  let nextId = 1;
  globalThis.requestAnimationFrame = cb => {
    const id = nextId++;
    queued.push({ id, cb });
    return id;
  };
  globalThis.cancelAnimationFrame = id => {
    const idx = queued.findIndex(item => item.id === id);
    if (idx !== -1) queued.splice(idx, 1);
  };

  try {
    assert.equal(runtime.handleKeyDown(noopEvent({ code: 'AltLeft', altKey: true })), true);
    runtime.handleMouseMove({ movementX: 60, movementY: -30 });

    // Drain rAF frames at 120 Hz (8.33ms steps)
    let ts = 100;
    let safety = 0;
    while (queued.length > 0 && safety < 40) {
      const frame = queued.shift();
      ts += 8.33;
      frame.cb(ts);
      safety++;
    }

    assert.ok(safety > 1, 'Expected smooth multi-frame interpolation');
    assert.equal(runtime.handleKeyUp(noopEvent({ code: 'AltLeft', altKey: false })), true);

    const flDown = calls.find(c => c[0] === 'down' && c[1] === 3);
    const flUp = calls.find(c => c[0] === 'up' && c[1] === 3);
    assert.ok(flDown && flUp);
    assert.equal(flUp[2], flDown[2] + 60);
    assert.equal(flUp[3], flDown[3] - 30);
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
  }
});

test('Free Look falls back to clientX/clientY when movementX/Y is 0 and ignores pointerlockchange if lock was never acquired', () => {
  const { runtime, calls } = createHarness();
  const noopEvent = extra => ({ preventDefault: () => {}, ...extra });
  const prevDoc = globalThis.document;
  globalThis.document = { pointerLockElement: null };

  try {
    assert.equal(runtime.handleKeyDown(noopEvent({ code: 'AltLeft', altKey: true })), true);
    // Simulate a stray pointerlockchange before lock is acquired; Free Look must stay active
    runtime.handlePointerLockChange();
    assert.equal(Boolean(runtime.freeLookState?.active), true);

    runtime.handleMouseMove({ movementX: 0, movementY: 0, clientX: 500, clientY: 300 });
    runtime.handleMouseMove({ movementX: 0, movementY: 0, clientX: 535, clientY: 280 });
    assert.equal(runtime.handleKeyUp(noopEvent({ code: 'AltLeft', altKey: false })), true);

    const flDown = calls.find(c => c[0] === 'down' && c[1] === 3);
    const flUp = calls.find(c => c[0] === 'up' && c[1] === 3);
    assert.ok(flDown && flUp);
    assert.equal(flUp[2], flDown[2] + 35);
    assert.equal(flUp[3], flDown[3] - 20);
  } finally {
    globalThis.document = prevDoc;
  }
});
