import test from 'node:test';
import assert from 'node:assert/strict';
import { KeymapRuntime } from '../src/keymap/runtime.js';
import { createVirtualKeymapApi } from '../src/virtual/virtualInputAdapter.js';

test('createVirtualKeymapApi integrates with KeymapRuntime without touching physical devices', () => {
  const calls = [];
  const mockVirtualBridge = {
    touchDown: (id, pid, x, y) => { calls.push({ fn: 'touchDown', id, pid, x, y }); return Promise.resolve({ ok: true }); },
    touchMove: (id, pid, x, y) => { calls.push({ fn: 'touchMove', id, pid, x, y }); return Promise.resolve({ ok: true }); },
    touchUp: (id, pid, x, y) => { calls.push({ fn: 'touchUp', id, pid, x, y }); return Promise.resolve({ ok: true }); },
    touchTap: (id, pid, x, y) => { calls.push({ fn: 'touchTap', id, pid, x, y }); return Promise.resolve({ ok: true }); },
    touchSwipe: (id, x1, y1, x2, y2, dur) => { calls.push({ fn: 'touchSwipe', id, x1, y1, x2, y2, dur }); return Promise.resolve({ ok: true }); },
    keyEvent: () => Promise.resolve({ ok: true }),
    keyText: () => Promise.resolve({ ok: true }),
    touchReleaseAll: id => { calls.push({ fn: 'releaseAll', id }); return Promise.resolve({ released: 0 }); }
  };

  const api = createVirtualKeymapApi(mockVirtualBridge);
  const profile = {
    id: 'virt-test-profile',
    controls: [
      { id: 'joy', type: 'joystick', x: 0.2, y: 0.8, radius: 0.1, upKey: 'KeyW', downKey: 'KeyS', leftKey: 'KeyA', rightKey: 'KeyD', steps: 2 },
      { id: 'jump', type: 'tap', x: 0.9, y: 0.7, key: 'Space', holdMode: 'hold' }
    ]
  };

  const runtime = new KeymapRuntime({
    api,
    getSerial: () => 'virt-1',
    getScreenSize: () => ({ width: 1000, height: 1000 }),
    getProfile: () => profile,
    getLegacyFallback: () => false,
    getPointerLockElement: () => null
  });

  const noopEvent = code => ({ code, preventDefault() {} });
  assert.equal(runtime.handleKeyDown(noopEvent('KeyW')), true);
  assert.equal(runtime.handleKeyDown(noopEvent('Space')), true);

  assert.ok(calls.some(c => c.fn === 'touchDown' && c.id === 'virt-1' && c.pid === 1));
  assert.ok(calls.some(c => c.fn === 'touchDown' && c.id === 'virt-1' && c.pid === 6));

  runtime.releaseAll();
  assert.ok(calls.some(c => c.fn === 'touchUp' && c.id === 'virt-1' && c.pid === 1));
  assert.ok(calls.some(c => c.fn === 'touchUp' && c.id === 'virt-1' && c.pid === 6));
});
