const MAX_POINTER_ID = 15;

// Maps Android KeyEvent codes (passed by UI/Keymap) to Linux Evdev scancodes for Emulator gRPC.
const ANDROID_TO_EVDEV = Object.freeze({
  4: 158,   // KEYCODE_BACK -> KEY_BACK
  3: 172,   // KEYCODE_HOME -> KEY_HOMEPAGE
  187: 580, // KEYCODE_APP_SWITCH -> KEY_APPSELECT
  66: 28,   // KEYCODE_ENTER -> KEY_ENTER
  160: 96,  // KEYCODE_NUMPAD_ENTER -> KEY_KPENTER
  67: 14,   // KEYCODE_DEL -> KEY_BACKSPACE
  112: 111, // KEYCODE_FORWARD_DEL -> KEY_DELETE
  61: 15,   // KEYCODE_TAB -> KEY_TAB
  62: 57,   // KEYCODE_SPACE -> KEY_SPACE
  111: 1,   // KEYCODE_ESCAPE -> KEY_ESC
  19: 103,  // KEYCODE_DPAD_UP -> KEY_UP
  20: 108,  // KEYCODE_DPAD_DOWN -> KEY_DOWN
  21: 105,  // KEYCODE_DPAD_LEFT -> KEY_LEFT
  22: 106,  // KEYCODE_DPAD_RIGHT -> KEY_RIGHT
  122: 102, // KEYCODE_MOVE_HOME -> KEY_HOME
  123: 107, // KEYCODE_MOVE_END -> KEY_END
  92: 104,  // KEYCODE_PAGE_UP -> KEY_PAGEUP
  93: 109,  // KEYCODE_PAGE_DOWN -> KEY_PAGEDOWN
  124: 110, // KEYCODE_INSERT -> KEY_INSERT
  59: 42,   // KEYCODE_SHIFT_LEFT -> KEY_LEFTSHIFT
  60: 54,   // KEYCODE_SHIFT_RIGHT -> KEY_RIGHTSHIFT
  113: 29,  // KEYCODE_CTRL_LEFT -> KEY_LEFTCTRL
  114: 97,  // KEYCODE_CTRL_RIGHT -> KEY_RIGHTCTRL
  57: 56,   // KEYCODE_ALT_LEFT -> KEY_LEFTALT
  58: 100,  // KEYCODE_ALT_RIGHT -> KEY_RIGHTALT
  115: 58,  // KEYCODE_CAPS_LOCK -> KEY_CAPSLOCK
  24: 115,  // KEYCODE_VOLUME_UP -> KEY_VOLUMEUP
  25: 114,  // KEYCODE_VOLUME_DOWN -> KEY_VOLUMEDOWN
  7: 11, 8: 2, 9: 3, 10: 4, 11: 5, 12: 6, 13: 7, 14: 8, 15: 9, 16: 10, // 0..9
  29: 30, 30: 48, 31: 46, 32: 32, 33: 18, 34: 33, 35: 34, 36: 35, 37: 23, // A..I
  38: 36, 39: 37, 40: 38, 41: 50, 42: 49, 43: 24, 44: 25, 45: 16, 46: 19, // J..R
  47: 31, 48: 20, 49: 22, 50: 47, 51: 17, 52: 45, 53: 21, 54: 44,         // S..Z
  69: 12, 70: 13, 71: 26, 72: 27, 73: 43, 74: 39, 75: 40, 68: 41, 55: 51, 56: 52, 76: 53,
  131: 59, 132: 60, 133: 61, 134: 62, 135: 63, 136: 64, 137: 65, 138: 66, 139: 67, 140: 68, 141: 87, 142: 88
});

function validCoord(value, name) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 8192) {
    throw new Error(`Invalid ${name} coordinate.`);
  }
  return Math.round(num);
}

function validPointerId(value, fallback = 0) {
  if (value === undefined || value === null) return fallback;
  if (!Number.isInteger(value) || value < 0 || value > MAX_POINTER_ID) {
    throw new Error(`Invalid pointerId: ${value}`);
  }
  return value;
}

/**
 * Translates virtual touch, multi-touch, swipe, and keyboard events into
 * EmulatorController gRPC calls with strict pointer tracking and release-all cleanup.
 */
class VirtualInputEngine {
  constructor({ getGrpcClient }) {
    if (typeof getGrpcClient !== 'function') {
      throw new Error('VirtualInputEngine requires getGrpcClient.');
    }
    this.getGrpcClient = getGrpcClient;
    this.activePointers = new Map(); // instanceId -> Map<pointerId, { x, y }>
    this.tapTimers = new Map(); // instanceId -> Set<Timeout>
    this.swipeTokens = new Map(); // instanceId -> number
  }

  _getPointerMap(instanceId) {
    let map = this.activePointers.get(instanceId);
    if (!map) {
      map = new Map();
      this.activePointers.set(instanceId, map);
    }
    return map;
  }

  _buildTouchesPayload(pointerMap, overrideSlot = null) {
    const touches = [];
    for (const [id, pt] of pointerMap.entries()) {
      if (overrideSlot && overrideSlot.identifier === id) continue;
      touches.push({
        x: pt.x,
        y: pt.y,
        identifier: id,
        pressure: 1024,
        touch_major: 4,
        touch_minor: 4
      });
    }
    if (overrideSlot) {
      touches.push(overrideSlot);
    }
    return touches;
  }

  async touchDown(instanceId, pointerId, rawX, rawY) {
    const pid = validPointerId(pointerId, 0);
    const x = validCoord(rawX, 'X');
    const y = validCoord(rawY, 'Y');
    const client = this.getGrpcClient(instanceId);
    const pointerMap = this._getPointerMap(instanceId);
    pointerMap.set(pid, { x, y });
    await client.sendTouch(this._buildTouchesPayload(pointerMap), 0);
    return { ok: true, down: true, pointerId: pid };
  }

  async touchMove(instanceId, pointerId, rawX, rawY) {
    const pid = validPointerId(pointerId, 0);
    const x = validCoord(rawX, 'X');
    const y = validCoord(rawY, 'Y');
    const client = this.getGrpcClient(instanceId);
    const pointerMap = this._getPointerMap(instanceId);
    pointerMap.set(pid, { x, y });
    await client.sendTouch(this._buildTouchesPayload(pointerMap), 0);
    return { ok: true, moved: true, pointerId: pid };
  }

  async touchUp(instanceId, pointerId, rawX, rawY) {
    const pid = validPointerId(pointerId, 0);
    const x = validCoord(rawX, 'X');
    const y = validCoord(rawY, 'Y');
    const client = this.getGrpcClient(instanceId);
    const pointerMap = this._getPointerMap(instanceId);
    pointerMap.delete(pid);
    const touches = this._buildTouchesPayload(pointerMap, {
      x,
      y,
      identifier: pid,
      pressure: 0,
      touch_major: 0,
      touch_minor: 0
    });
    await client.sendTouch(touches, 0);
    return { ok: true, up: true, pointerId: pid };
  }

  async tap(instanceId, pointerId = 9, rawX, rawY) {
    const pid = validPointerId(pointerId, 9);
    const x = validCoord(rawX, 'X');
    const y = validCoord(rawY, 'Y');
    await this.touchDown(instanceId, pid, x, y);

    let timers = this.tapTimers.get(instanceId);
    if (!timers) {
      timers = new Set();
      this.tapTimers.set(instanceId, timers);
    }
    const timer = setTimeout(() => {
      timers.delete(timer);
      this.touchUp(instanceId, pid, x, y).catch(() => {});
    }, 24);
    timers.add(timer);
    return { ok: true, tapped: true, x, y, pointerId: pid };
  }

  async swipe(instanceId, rawX1, rawY1, rawX2, rawY2, rawDurationMs = 220) {
    const x1 = validCoord(rawX1, 'Start X');
    const y1 = validCoord(rawY1, 'Start Y');
    const x2 = validCoord(rawX2, 'End X');
    const y2 = validCoord(rawY2, 'End Y');
    const duration = Number.isFinite(Number(rawDurationMs))
      ? Math.max(40, Math.min(5000, Math.round(Number(rawDurationMs))))
      : 220;

    const token = (this.swipeTokens.get(instanceId) || 0) + 1;
    this.swipeTokens.set(instanceId, token);

    const pid = 8;
    await this.touchDown(instanceId, pid, x1, y1);
    const steps = Math.max(4, Math.min(20, Math.round(duration / 16)));
    const stepMs = Math.max(8, Math.round(duration / steps));

    for (let i = 1; i <= steps; i++) {
      if (this.swipeTokens.get(instanceId) !== token) {
        return { ok: false, aborted: true };
      }
      await new Promise(resolve => setTimeout(resolve, stepMs));
      if (this.swipeTokens.get(instanceId) !== token) {
        return { ok: false, aborted: true };
      }
      const t = i / steps;
      const ix = Math.round(x1 + (x2 - x1) * t);
      const iy = Math.round(y1 + (y2 - y1) * t);
      await this.touchMove(instanceId, pid, ix, iy);
    }

    await this.touchUp(instanceId, pid, x2, y2);
    return { ok: true, swiped: true };
  }

  async keyEvent(instanceId, action, keycode, key = '') {
    if (!Number.isInteger(keycode) || keycode <= 0) {
      throw new Error('Invalid keycode.');
    }
    const client = this.getGrpcClient(instanceId);
    const eventType =
      action === 1 || action === 'keyup'
        ? 'keyup'
        : action === 'keypress'
          ? 'keypress'
          : 'keydown';
    const evdevCode = ANDROID_TO_EVDEV[keycode] || keycode;
    await client.sendKey({
      codeType: 'Evdev',
      eventType,
      keyCode: evdevCode,
      key: typeof key === 'string' ? key : '',
      text: ''
    });
    return { ok: true, eventType, keycode, evdevCode };
  }

  async keyText(instanceId, text) {
    if (typeof text !== 'string') {
      throw new Error('Text must be a string.');
    }
    if (text.length > 1024 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) {
      throw new Error('Text contains unsupported control characters or exceeds 1024 chars.');
    }
    if (!text.length) return { ok: true, characters: 0 };
    const client = this.getGrpcClient(instanceId);
    await client.sendKey({
      codeType: 'Evdev',
      eventType: 'keypress',
      keyCode: 0,
      key: '',
      text
    });
    return { ok: true, characters: text.length };
  }

  async releaseAll(instanceId) {
    this.swipeTokens.set(instanceId, (this.swipeTokens.get(instanceId) || 0) + 1);
    const timers = this.tapTimers.get(instanceId);
    if (timers) {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    }

    const pointerMap = this.activePointers.get(instanceId);
    if (!pointerMap || pointerMap.size === 0) {
      return { released: 0 };
    }

    const releaseTouches = [];
    for (const [id, pt] of pointerMap.entries()) {
      releaseTouches.push({
        x: pt.x,
        y: pt.y,
        identifier: id,
        pressure: 0,
        touch_major: 0,
        touch_minor: 0
      });
    }
    const count = releaseTouches.length;
    pointerMap.clear();

    try {
      const client = this.getGrpcClient(instanceId);
      await client.sendTouch(releaseTouches, 0);
    } catch {
      /* session may already be closed */
    }
    return { released: count };
  }
}

module.exports = {
  VirtualInputEngine,
  ANDROID_TO_EVDEV,
  validCoord,
  validPointerId
};
