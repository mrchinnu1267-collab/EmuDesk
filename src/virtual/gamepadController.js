import { ANDROID_KEYCODE_MAP } from '../keymap/androidKeycodes.js';
import { createDefaultGamepadConfig } from '../keymap/presets.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clamp01(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0.5;
  return Math.max(0, Math.min(1, num));
}

/**
 * Computes radial dead-zone adjusted stick vector with resting calibration offset.
 */
export function applyStickCalibration(rawX = 0, rawY = 0, offsetX = 0, offsetY = 0, deadZone = 0.15) {
  const dz = clamp(Number(deadZone) || 0.15, 0.02, 0.5);
  const cx = clamp((Number(rawX) || 0) - (Number(offsetX) || 0), -1, 1);
  const cy = clamp((Number(rawY) || 0) - (Number(offsetY) || 0), -1, 1);
  const mag = Math.hypot(cx, cy);
  if (!Number.isFinite(mag) || mag <= dz) {
    return { x: 0, y: 0, magnitude: 0, active: false };
  }
  const normalized = Math.min(1, (mag - dz) / (1 - dz));
  const scale = normalized / mag;
  return {
    x: cx * scale,
    y: cy * scale,
    magnitude: normalized,
    active: true
  };
}

/**
 * Validates and sanitizes an individual button mapping before dispatch.
 */
export function validateGamepadMapping(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.buttonIndex === null || entry.buttonIndex === undefined || entry.buttonIndex === '') return null;
  const buttonIndex = Math.round(Number(entry.buttonIndex));
  if (!Number.isInteger(buttonIndex) || buttonIndex < 0 || buttonIndex > 16) return null;

  if (entry.action === 'key') {
    const key = typeof entry.key === 'string' ? entry.key.trim() : '';
    const androidCode = ANDROID_KEYCODE_MAP[key];
    if (!key || !androidCode) return null;
    return { buttonIndex, action: 'key', key, androidCode, label: entry.label || key };
  }

  return {
    buttonIndex,
    action: 'tap',
    x: clamp01(entry.x),
    y: clamp01(entry.y),
    holdMode: entry.holdMode === 'instant' ? 'instant' : 'hold',
    label: entry.label || `Button ${buttonIndex}`
  };
}

/**
 * Manages HTML5 Gamepad API polling, calibration, dead-zone filtering,
 * analog stick touch streaming, and configurable button bindings isolated to Virtual Android.
 */
export class VirtualGamepadController {
  constructor(options) {
    this.api = options.api;
    this.getSerial = options.getSerial;
    this.getScreenSize = options.getScreenSize;
    this.getProfile = options.getProfile;
    this.onStatusChange = options.onStatusChange || (() => {});
    this.onError = options.onError || (() => {});

    this.navigatorObj = options.navigatorObj || (typeof navigator !== 'undefined' ? navigator : null);
    this.windowObj = options.windowObj || (typeof window !== 'undefined' ? window : null);
    this.raf = options.raf || (typeof requestAnimationFrame === 'function' ? cb => requestAnimationFrame(cb) : null);
    this.cancelRaf = options.cancelRaf || (typeof cancelAnimationFrame === 'function' ? id => cancelAnimationFrame(id) : null);

    this.started = false;
    this.rafId = 0;
    this.lastStatusSignature = '';
    this.prevButtons = new Map(); // buttonIndex -> boolean
    this.heldKeys = new Map(); // buttonIndex -> { androidCode, key }
    this.heldTapPointers = new Map(); // buttonIndex -> { pid, x, y, width, height }
    this.leftStickState = { down: false, lastX: 0, lastY: 0, width: 0, height: 0, pid: 13 };
    this.rightStickState = { down: false, lastX: 0, lastY: 0, accumX: 0, accumY: 0, width: 0, height: 0, pid: 14 };

    this._onConnected = () => {
      this._syncStatus();
      this._ensurePolling();
    };
    this._onDisconnected = () => {
      this.releaseAll();
      this._syncStatus();
    };
  }

  _getGamepads() {
    if (!this.navigatorObj || typeof this.navigatorObj.getGamepads !== 'function') return [];
    const raw = this.navigatorObj.getGamepads() || [];
    const list = [];
    for (let i = 0; i < raw.length; i += 1) {
      if (raw[i] && raw[i].connected !== false) {
        list.push(raw[i]);
      }
    }
    return list;
  }

  _getActiveGamepad() {
    const pads = this._getGamepads();
    return pads[0] || null;
  }

  _getConfig() {
    const profile = this.getProfile?.();
    return profile?.gamepad || createDefaultGamepadConfig();
  }

  _toScreen(nx, ny) {
    const size = this.getScreenSize?.();
    if (!size || !size.width || !size.height) return null;
    return {
      x: clamp(Math.round(nx * size.width), 0, size.width - 1),
      y: clamp(Math.round(ny * size.height), 0, size.height - 1),
      width: size.width,
      height: size.height
    };
  }

  _send(fn) {
    Promise.resolve(fn()).catch(err => {
      this.onError(err?.message || 'Gamepad input injection failed.');
    });
  }

  _allocTapPointerId() {
    const used = new Set();
    if (this.leftStickState.down) used.add(13);
    if (this.rightStickState.down) used.add(14);
    for (const item of this.heldTapPointers.values()) used.add(item.pid);
    for (const slot of [15, 14, 12, 11]) {
      if (!used.has(slot)) return slot;
    }
    return 15;
  }

  _syncStatus(force = false) {
    const pads = this._getGamepads();
    const active = pads[0] || null;
    const status = {
      connected: Boolean(active),
      count: pads.length,
      id: active?.id || '',
      index: active?.index ?? -1,
      mapping: active?.mapping || ''
    };
    const sig = `${status.connected}|${status.count}|${status.index}|${status.id}`;
    if (force || sig !== this.lastStatusSignature) {
      this.lastStatusSignature = sig;
      this.onStatusChange(status);
    }
    return status;
  }

  start() {
    if (this.started) return;
    this.started = true;
    if (this.windowObj?.addEventListener) {
      this.windowObj.addEventListener('gamepadconnected', this._onConnected);
      this.windowObj.addEventListener('gamepaddisconnected', this._onDisconnected);
    }
    const status = this._syncStatus(true);
    if (status.connected) {
      this._ensurePolling();
    }
  }

  refresh() {
    const status = this._syncStatus(true);
    if (this.started && status.connected) {
      this._ensurePolling();
    }
    return status;
  }

  stop() {
    if (!this.started) return;
    this.started = false;
    if (this.rafId && this.cancelRaf) {
      this.cancelRaf(this.rafId);
      this.rafId = 0;
    }
    if (this.windowObj?.removeEventListener) {
      this.windowObj.removeEventListener('gamepadconnected', this._onConnected);
      this.windowObj.removeEventListener('gamepaddisconnected', this._onDisconnected);
    }
    this.releaseAll();
  }

  _ensurePolling() {
    if (!this.started || this.rafId || !this.raf) return;
    const step = () => {
      if (!this.started) {
        this.rafId = 0;
        return;
      }
      this.pollFrame();
      if (this._getActiveGamepad()) {
        this.rafId = this.raf(step);
      } else {
        this.rafId = 0;
      }
    };
    this.rafId = this.raf(step);
  }

  /**
   * Captures current resting stick axes as calibration zero-offsets.
   */
  calibrateCurrentCenter() {
    const pad = this._getActiveGamepad();
    if (!pad || !Array.isArray(pad.axes)) return null;
    return {
      lx: clamp(Number(pad.axes[0]) || 0, -0.3, 0.3),
      ly: clamp(Number(pad.axes[1]) || 0, -0.3, 0.3),
      rx: clamp(Number(pad.axes[2]) || 0, -0.3, 0.3),
      ry: clamp(Number(pad.axes[3]) || 0, -0.3, 0.3)
    };
  }

  pollFrame() {
    this._syncStatus(false);
    const pad = this._getActiveGamepad();
    const cfg = this._getConfig();
    const serial = this.getSerial?.();

    if (!pad || !cfg?.enabled || !serial) {
      if (
        this.leftStickState.down ||
        this.rightStickState.down ||
        this.heldTapPointers.size > 0 ||
        this.heldKeys.size > 0
      ) {
        this.releaseAll();
      }
      return;
    }

    const size = this.getScreenSize?.();
    if (!size?.width || !size?.height) return;

    const offsets = cfg.axisOffsets || {};
    this._processLeftStick(pad, cfg, offsets, serial, size);
    this._processRightStick(pad, cfg, offsets, serial, size);
    this._processButtons(pad, cfg, serial);
  }

  _processLeftStick(pad, cfg, offsets, serial, size) {
    if (cfg.leftStickMode === 'disabled') {
      this._releaseLeftStick(serial);
      return;
    }

    const vec = applyStickCalibration(
      pad.axes?.[0] ?? 0,
      pad.axes?.[1] ?? 0,
      offsets.lx ?? 0,
      offsets.ly ?? 0,
      cfg.deadZone
    );

    if (!vec.active) {
      this._releaseLeftStick(serial);
      return;
    }

    const center = this._toScreen(cfg.stickX ?? 0.17, cfg.stickY ?? 0.74);
    if (!center) return;
    const radiusPx = Math.max(24, Math.round((cfg.stickRadius || 0.12) * Math.min(size.width, size.height)));

    let dx = vec.x;
    let dy = vec.y;
    if (cfg.leftStickMode === 'dpad') {
      if (Math.abs(dx) >= Math.abs(dy)) {
        dx = dx >= 0 ? 1 : -1;
        dy = 0;
      } else {
        dy = dy >= 0 ? 1 : -1;
        dx = 0;
      }
    }

    const targetX = clamp(Math.round(center.x + dx * radiusPx), 0, size.width - 1);
    const targetY = clamp(Math.round(center.y + dy * radiusPx), 0, size.height - 1);

    if (!this.leftStickState.down) {
      this.leftStickState = { down: true, lastX: targetX, lastY: targetY, width: size.width, height: size.height, pid: 13 };
      this._send(async () => {
        await this.api.keymapTouchDown(serial, center.x, center.y, false, 13, size.width, size.height);
        await this.api.keymapTouchMove(serial, targetX, targetY, false, 13, size.width, size.height);
      });
    } else if (targetX !== this.leftStickState.lastX || targetY !== this.leftStickState.lastY) {
      this.leftStickState.lastX = targetX;
      this.leftStickState.lastY = targetY;
      this._send(() => this.api.keymapTouchMove(serial, targetX, targetY, false, 13, size.width, size.height));
    }
  }

  _processRightStick(pad, cfg, offsets, serial, size) {
    if (cfg.rightStickMode === 'disabled') {
      this._releaseRightStick(serial);
      return;
    }

    const vec = applyStickCalibration(
      pad.axes?.[2] ?? 0,
      pad.axes?.[3] ?? 0,
      offsets.rx ?? 0,
      offsets.ry ?? 0,
      cfg.deadZone
    );

    if (!vec.active) {
      this._releaseRightStick(serial);
      return;
    }

    const center = this._toScreen(cfg.rightStickX ?? 0.7, cfg.rightStickY ?? 0.46);
    if (!center) return;
    const radiusPx = Math.max(24, Math.round((cfg.rightStickRadius || 0.16) * Math.min(size.width, size.height)));
    const sens = clamp(Number(cfg.sensitivity) || 1.3, 0.2, 4);

    if (!this.rightStickState.down) {
      this.rightStickState = {
        down: true,
        lastX: center.x,
        lastY: center.y,
        accumX: 0,
        accumY: 0,
        width: size.width,
        height: size.height,
        pid: 14
      };
      this._send(() => this.api.keymapTouchDown(serial, center.x, center.y, false, 14, size.width, size.height));
    }

    this.rightStickState.accumX += vec.x * 16 * sens;
    this.rightStickState.accumY += vec.y * 16 * sens;
    const targetX = clamp(Math.round(center.x + clamp(this.rightStickState.accumX, -radiusPx, radiusPx)), 0, size.width - 1);
    const targetY = clamp(Math.round(center.y + clamp(this.rightStickState.accumY, -radiusPx, radiusPx)), 0, size.height - 1);

    if (Math.abs(this.rightStickState.accumX) >= radiusPx || Math.abs(this.rightStickState.accumY) >= radiusPx) {
      this.rightStickState.accumX = clamp(this.rightStickState.accumX, -radiusPx, radiusPx);
      this.rightStickState.accumY = clamp(this.rightStickState.accumY, -radiusPx, radiusPx);
    }

    if (targetX !== this.rightStickState.lastX || targetY !== this.rightStickState.lastY) {
      this.rightStickState.lastX = targetX;
      this.rightStickState.lastY = targetY;
      this._send(() => this.api.keymapTouchMove(serial, targetX, targetY, false, 14, size.width, size.height));
    }
  }

  _processButtons(pad, cfg, serial) {
    const rawMappings = Array.isArray(cfg.buttonMappings) ? cfg.buttonMappings : [];
    const mappingByButton = new Map();
    for (const raw of rawMappings) {
      const valid = validateGamepadMapping(raw);
      if (valid) mappingByButton.set(valid.buttonIndex, valid);
    }

    const buttons = Array.isArray(pad.buttons) ? pad.buttons : [];
    for (let i = 0; i < buttons.length; i += 1) {
      const btn = buttons[i];
      const isPressed = Boolean(btn?.pressed || (typeof btn?.value === 'number' && btn.value > 0.35));
      const wasPressed = Boolean(this.prevButtons.get(i));
      this.prevButtons.set(i, isPressed);

      const binding = mappingByButton.get(i);
      if (isPressed && !wasPressed && binding) {
        if (binding.action === 'key') {
          this.heldKeys.set(i, { androidCode: binding.androidCode, key: binding.key });
          this._send(() => this.api.keyEvent?.(serial, 0, binding.androidCode, binding.key));
        } else {
          const pt = this._toScreen(binding.x, binding.y);
          if (!pt) continue;
          const pid = this._allocTapPointerId();
          if (binding.holdMode === 'instant') {
            this._send(() => this.api.keymapTap(serial, pt.x, pt.y, pid, pt.width, pt.height));
          } else {
            this.heldTapPointers.set(i, { pid, x: pt.x, y: pt.y, width: pt.width, height: pt.height });
            this._send(() => this.api.keymapTouchDown(serial, pt.x, pt.y, false, pid, pt.width, pt.height));
          }
        }
      } else if (!isPressed && wasPressed) {
        const keyInfo = this.heldKeys.get(i);
        if (keyInfo) {
          this.heldKeys.delete(i);
          this._send(() => this.api.keyEvent?.(serial, 1, keyInfo.androidCode, keyInfo.key));
        }
        const tapInfo = this.heldTapPointers.get(i);
        if (tapInfo) {
          this.heldTapPointers.delete(i);
          this._send(() => this.api.keymapTouchUp(serial, tapInfo.x, tapInfo.y, false, tapInfo.pid, tapInfo.width, tapInfo.height));
        }
      }
    }
  }

  _releaseLeftStick(serial) {
    if (!this.leftStickState.down) return;
    const st = this.leftStickState;
    this.leftStickState = { down: false, lastX: 0, lastY: 0, width: 0, height: 0, pid: 13 };
    if (serial) {
      this._send(() => this.api.keymapTouchUp(serial, st.lastX, st.lastY, false, 13, st.width, st.height));
    }
  }

  _releaseRightStick(serial) {
    if (!this.rightStickState.down) return;
    const st = this.rightStickState;
    this.rightStickState = { down: false, lastX: 0, lastY: 0, accumX: 0, accumY: 0, width: 0, height: 0, pid: 14 };
    if (serial) {
      this._send(() => this.api.keymapTouchUp(serial, st.lastX, st.lastY, false, 14, st.width, st.height));
    }
  }

  releaseAll() {
    const serial = this.getSerial?.();
    this._releaseLeftStick(serial);
    this._releaseRightStick(serial);

    if (serial) {
      for (const tapInfo of this.heldTapPointers.values()) {
        this._send(() => this.api.keymapTouchUp(serial, tapInfo.x, tapInfo.y, false, tapInfo.pid, tapInfo.width, tapInfo.height));
      }
      for (const keyInfo of this.heldKeys.values()) {
        this._send(() => this.api.keyEvent?.(serial, 1, keyInfo.androidCode, keyInfo.key));
      }
    }

    this.heldTapPointers.clear();
    this.heldKeys.clear();
    this.prevButtons.clear();
  }
}
