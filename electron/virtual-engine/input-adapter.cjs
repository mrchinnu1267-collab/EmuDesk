const MAX_POINTER_ID = 15;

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
    const eventType = action === 1 ? 'keyup' : 'keydown';
    await client.sendKey({
      codeType: 'Evdev',
      eventType,
      keyCode: keycode,
      key: typeof key === 'string' ? key : '',
      text: ''
    });
    return { ok: true, eventType, keycode };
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
  validCoord,
  validPointerId
};
