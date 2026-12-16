import { mouseButtonToCode } from './presets.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function computeJoystickPoint(centerX, centerY, radiusPx, directions, screenW, screenH) {
  const dx = (directions.right ? 1 : 0) - (directions.left ? 1 : 0);
  const dy = (directions.down ? 1 : 0) - (directions.up ? 1 : 0);
  if (dx === 0 && dy === 0) {
    return {
      x: clamp(Math.round(centerX), 0, Math.max(0, screenW - 1)),
      y: clamp(Math.round(centerY), 0, Math.max(0, screenH - 1))
    };
  }
  const len = Math.hypot(dx, dy);
  return {
    x: clamp(Math.round(centerX + (dx / len) * radiusPx), 0, Math.max(0, screenW - 1)),
    y: clamp(Math.round(centerY + (dy / len) * radiusPx), 0, Math.max(0, screenH - 1))
  };
}

/**
 * Coordinates keyboard, mouse-look (Pointer Lock), joystick, turbo tap, swipe,
 * and macro mappings against the active Android screen via IPC touch primitives.
 */
export class KeymapRuntime {
  constructor(options) {
    this.api = options.api;
    this.getSerial = options.getSerial;
    this.getScreenSize = options.getScreenSize;
    this.getProfile = options.getProfile;
    this.getLegacyFallback = options.getLegacyFallback;
    this.getPointerLockElement = options.getPointerLockElement;
    this.onActiveChange = options.onActiveChange || (() => {});
    this.onAimLockChange = options.onAimLockChange || (() => {});
    this.onError = options.onError || (() => {});

    this.heldKeys = new Set();
    this.activeIds = new Set();
    this.tapHeldCoords = new Map();
    this.crazyTimers = new Map();
    this.joystickStates = new Map();
    this.dpadStates = new Map();
    this.skillStates = new Map();
    this.macroRunning = new Set();
    this.aimState = null;
    this.aimRafId = 0;
    this.freeLookState = null;
    this.aimFireState = null;
    this.aimScopePt = null;
    this.lastCursorPos = null;
    this.activeTouchOwner = null;
    this.tapPointerIds = new Map();
    this.nextTapPointerId = 6;
    this.skillPointerIds = new Map();
    this.nextSkillPointerId = 11;
  }

  _getTapPointerId(id) {
    if (!this.tapPointerIds.has(id)) {
      const slot = this.nextTapPointerId;
      this.nextTapPointerId = slot >= 9 ? 6 : slot + 1;
      this.tapPointerIds.set(id, slot);
    }
    return this.tapPointerIds.get(id);
  }

  _getSkillPointerId(id) {
    if (!this.skillPointerIds.has(id)) {
      const slot = this.nextSkillPointerId;
      this.nextSkillPointerId = slot >= 12 ? 11 : slot + 1;
      this.skillPointerIds.set(id, slot);
    }
    return this.skillPointerIds.get(id);
  }

  _notifyActive() {
    this.onActiveChange(new Set(this.activeIds));
  }

  _toScreen(nx, ny) {
    const size = this.getScreenSize();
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
      this.onError(err?.message || 'Keymap touch injection failed.');
    });
  }

  isCodeMapped(code) {
    const profile = this.getProfile();
    if (!profile?.controls?.length) return false;
    return profile.controls.some(ctrl => {
      if (ctrl.type === 'joystick' || ctrl.type === 'dpad') {
        return [ctrl.upKey, ctrl.downKey, ctrl.leftKey, ctrl.rightKey].includes(code);
      }
      if (ctrl.type === 'skill') {
        return ctrl.key === code || (Boolean(ctrl.cancelKey) && ctrl.cancelKey === code && this.skillStates.has(ctrl.id));
      }
      if (ctrl.type === 'aim') {
        return (
          ctrl.toggleKey === code ||
          ctrl.freeLookKey === code ||
          ctrl.scopeKey === code ||
          (this.aimState?.locked && ctrl.fireKey === code)
        );
      }
      return ctrl.key === code;
    });
  }

  handleKeyDown(event) {
    if (event.metaKey) return false;
    const code = event.code;
    if (!this.isCodeMapped(code)) return false;

    event.preventDefault();
    if (event.repeat) return true;
    return this._handleInputDown(code);
  }

  handleKeyUp(event) {
    const code = event.code;
    if (!this.heldKeys.has(code)) return false;
    event.preventDefault();
    return this._handleInputUp(code);
  }

  isMouseEventMapped(event) {
    const code = mouseButtonToCode(event.button);
    const profile = this.getProfile();
    if (!profile?.controls?.length) return false;

    const aimCtrl = profile.controls.find(c => c.type === 'aim');
    const aimFireMatch = this.aimState?.locked && aimCtrl && aimCtrl.fireKey === code;
    const aimScopeMatch = aimCtrl && aimCtrl.scopeKey === code;
    const directMatch = profile.controls.some(c => c.type !== 'aim' && c.key === code);
    return Boolean(aimFireMatch || aimScopeMatch || directMatch);
  }

  handleMouseDown(event) {
    if (!this.isMouseEventMapped(event)) return false;
    const code = mouseButtonToCode(event.button);
    event.preventDefault();
    return this._handleInputDown(code);
  }

  handleMouseUp(event) {
    const code = mouseButtonToCode(event.button);
    if (!this.heldKeys.has(code)) return false;
    event.preventDefault();
    return this._handleInputUp(code);
  }

  _processLookDelta(state, anchorX, anchorY, pointerId, dx, dy, ctrl, serial, size, legacy, options = {}) {
    const { radiusOverride, allowRecenter = true } = options;
    const sensX = Number(ctrl.sensitivityX) || 1.2;
    const sensY = Number(ctrl.sensitivityY) || 1.0;
    const invert = ctrl.invertY ? -1 : 1;

    state.accumX += dx * sensX;
    state.accumY += dy * sensY * invert;
    const intX = Math.trunc(state.accumX);
    const intY = Math.trunc(state.accumY);
    state.accumX -= intX;
    state.accumY -= intY;
    if (intX === 0 && intY === 0) return;

    const wasDown = Boolean(state.fingerDown);
    if (!wasDown) {
      state.fingerDown = true;
      state.currentX = anchorX;
      state.currentY = anchorY;
      this.activeTouchOwner = ctrl.id;
      this._send(() => this.api.keymapTouchDown(serial, anchorX, anchorY, legacy, pointerId, size.width, size.height));
    }

    // Keep right-half camera / fire drags out of the left-half joystick region (x < 0.52).
    const minX = anchorX >= size.width * 0.5 ? Math.round(size.width * 0.52) : 0;
    const maxX = size.width - 1;
    const nextX = clamp(state.currentX + intX, minX, maxX);
    const nextY = clamp(state.currentY + intY, 0, size.height - 1);
    const moved = nextX !== state.currentX || nextY !== state.currentY;
    state.currentX = nextX;
    state.currentY = nextY;
    if (moved || !wasDown) {
      this._send(() => this.api.keymapTouchMove(serial, nextX, nextY, legacy, pointerId, size.width, size.height));
    }

    const lookRadius = radiusOverride ?? ctrl.lookRadius ?? 0.16;
    const maxRadiusPx = Math.max(36, Math.round(lookRadius * Math.min(size.width, size.height)));
    const dist = Math.hypot(nextX - anchorX, nextY - anchorY);
    const atBoundary = nextX <= minX + 2 || nextY <= 2 || nextX >= maxX - 2 || nextY >= size.height - 3;

    // Never lift (touchUp) active Fire (pointer 5) or Free Look (pointer 3) fingers mid-hold,
    // because ACTION_UP interrupts continuous firing and resets Free Look camera.
    if (allowRecenter && ctrl.autoRecenter !== false && (dist >= maxRadiusPx || atBoundary)) {
      this._send(() => this.api.keymapTouchUp(serial, nextX, nextY, legacy, pointerId, size.width, size.height));
      this._send(() => this.api.keymapTouchDown(serial, anchorX, anchorY, legacy, pointerId, size.width, size.height));
      state.currentX = anchorX;
      state.currentY = anchorY;
    }
  }

  _flushAimOrFireStep() {
    const serial = this.getSerial();
    const size = this.getScreenSize();
    if (!serial || !size?.width || !size?.height) return;
    const legacy = this.getLegacyFallback();

    if (this.aimFireState?.fingerDown) {
      const fire = this.aimFireState;
      const dx = fire.pendingDx || 0;
      const dy = fire.pendingDy || 0;
      fire.pendingDx = 0;
      fire.pendingDy = 0;
      if (dx !== 0 || dy !== 0) {
        const fireAnchor = this._toScreen(fire.control.fireX, fire.control.fireY);
        if (fireAnchor) {
          this._processLookDelta(
            fire,
            fireAnchor.x,
            fireAnchor.y,
            5,
            dx,
            dy,
            fire.control,
            serial,
            size,
            legacy,
            { allowRecenter: false }
          );
        }
      }
      return;
    }

    if (this.aimState?.locked) {
      const aim = this.aimState;
      const dx = aim.pendingDx || 0;
      const dy = aim.pendingDy || 0;
      aim.pendingDx = 0;
      aim.pendingDy = 0;
      if ((dx !== 0 || dy !== 0) && aim.control) {
        const anchor = this._toScreen(aim.control.x, aim.control.y);
        if (anchor) {
          this._processLookDelta(aim, anchor.x, anchor.y, 2, dx, dy, aim.control, serial, size, legacy, { allowRecenter: true });
        }
      }
    }
  }

  _scheduleAimLoop() {
    if (typeof requestAnimationFrame !== 'function') {
      this._flushAimOrFireStep();
      return;
    }
    if (this.aimRafId) return;
    this.aimRafId = requestAnimationFrame(() => {
      this.aimRafId = 0;
      this._flushAimOrFireStep();
    });
  }

  _scheduleFreeLookLoop() {
    const fl = this.freeLookState;
    if (!fl || !fl.active || fl.rafId) return;
    if (typeof requestAnimationFrame !== 'function') {
      const serial = this.getSerial();
      const size = this.getScreenSize();
      const anchor = this._toScreen(fl.control.freeLookX ?? 0.69, fl.control.freeLookY ?? 0.43);
      if (serial && size && anchor) {
        const dx = fl.remX || 0;
        const dy = fl.remY || 0;
        fl.remX = 0;
        fl.remY = 0;
        if (dx !== 0 || dy !== 0) {
          this._processLookDelta(fl, anchor.x, anchor.y, 3, dx, dy, fl.control, serial, size, this.getLegacyFallback(), { allowRecenter: false });
        }
      }
      return;
    }

    const step = now => {
      const state = this.freeLookState;
      if (!state || !state.active) return;
      state.rafId = 0;

      const ts = typeof now === 'number' && Number.isFinite(now) ? now : performance.now();
      const dt = state.lastTs ? clamp(ts - state.lastTs, 1, 33) : 16.67;
      state.lastTs = ts;

      // Time-based displacement interpolation: 100% mass-conserving across 60–164 Hz.
      const alpha = 1 - Math.exp(-dt / 14);
      const stepX = Math.abs(state.remX) < 0.12 ? state.remX : state.remX * alpha;
      const stepY = Math.abs(state.remY) < 0.12 ? state.remY : state.remY * alpha;
      state.remX -= stepX;
      state.remY -= stepY;

      const serial = this.getSerial();
      const size = this.getScreenSize();
      const anchor = this._toScreen(state.control.freeLookX ?? 0.69, state.control.freeLookY ?? 0.43);
      if (serial && size?.width && size?.height && anchor && (stepX !== 0 || stepY !== 0)) {
        this._processLookDelta(
          state,
          anchor.x,
          anchor.y,
          3,
          stepX,
          stepY,
          state.control,
          serial,
          size,
          this.getLegacyFallback(),
          { allowRecenter: false }
        );
      }

      if (Math.abs(state.remX) >= 0.01 || Math.abs(state.remY) >= 0.01) {
        state.rafId = requestAnimationFrame(step);
      } else {
        state.remX = 0;
        state.remY = 0;
        state.lastTs = 0;
      }
    };

    fl.rafId = requestAnimationFrame(step);
  }

  handleMouseMove(event) {
    if (typeof event?.clientX === 'number' && typeof event?.clientY === 'number') {
      this.lastCursorPos = { clientX: event.clientX, clientY: event.clientY };
    }

    const serial = this.getSerial();
    const size = this.getScreenSize();
    if (!serial || !size?.width || !size?.height) return;

    if (this.skillStates.size > 0) {
      const legacy = this.getLegacyFallback();
      const pointerLocked = typeof document !== 'undefined' && Boolean(document.pointerLockElement);
      for (const st of this.skillStates.values()) {
        if (st.cancelled) continue;
        const sens = clamp(Number(st.control.sensitivity) || 1.2, 0.2, 5);
        if (!pointerLocked && typeof event?.clientX === 'number' && typeof event?.clientY === 'number') {
          if (st.anchorClientX == null || st.anchorClientY == null) {
            st.anchorClientX = event.clientX;
            st.anchorClientY = event.clientY;
          }
          st.dx = (event.clientX - st.anchorClientX) * sens;
          st.dy = (event.clientY - st.anchorClientY) * sens;
        } else {
          st.dx += (event?.movementX || 0) * sens;
          st.dy += (event?.movementY || 0) * sens;
        }
        const dist = Math.hypot(st.dx, st.dy);
        let vx = st.dx;
        let vy = st.dy;
        if (dist > st.radiusPx && dist > 0) {
          const scale = st.radiusPx / dist;
          vx *= scale;
          vy *= scale;
        }
        const nx = clamp(Math.round(st.originX + vx), 0, size.width - 1);
        const ny = clamp(Math.round(st.originY + vy), 0, size.height - 1);
        if (nx !== st.currentX || ny !== st.currentY) {
          st.currentX = nx;
          st.currentY = ny;
          this._send(() => this.api.keymapTouchMove(serial, nx, ny, legacy, st.pointerId, size.width, size.height));
        }
      }
    }

    const dx = event.movementX || 0;
    const dy = event.movementY || 0;
    if (dx === 0 && dy === 0) return;

    if (this.freeLookState?.active) {
      this.freeLookState.remX += dx;
      this.freeLookState.remY += dy;
      this._scheduleFreeLookLoop();
      return;
    }

    if (this.aimFireState?.fingerDown) {
      this.aimFireState.pendingDx += dx;
      this.aimFireState.pendingDy += dy;
      this._scheduleAimLoop();
      return;
    }

    if (!this.aimState?.locked) return;
    this.aimState.pendingDx += dx;
    this.aimState.pendingDy += dy;
    this._scheduleAimLoop();
  }

  handlePointerLockChange() {
    const target = this.getPointerLockElement();
    const locked = Boolean(target && document.pointerLockElement === target);
    if (!locked) {
      if (this.freeLookState?.active && this.freeLookState.startedLock) {
        this._stopFreeLook(false);
      }
      if (this.aimState?.locked) {
        this._disengageAim(false);
      }
    }
  }

  _handleInputDown(code) {
    const profile = this.getProfile();
    const serial = this.getSerial();
    if (!profile || !serial) return false;

    this.heldKeys.add(code);
    const legacy = this.getLegacyFallback();

    for (const ctrl of profile.controls) {
      if (ctrl.type === 'aim') {
        if (ctrl.toggleKey === code) {
          this._toggleAimLock(ctrl);
          continue;
        }
        if (ctrl.freeLookKey === code) {
          this._startFreeLook(ctrl);
          continue;
        }
        if (this.aimState?.locked && ctrl.fireKey === code) {
          if (this.aimFireState?.fingerDown) continue;
          const pt = this._toScreen(ctrl.fireX, ctrl.fireY);
          if (pt) {
            this.activeIds.add(`${ctrl.id}:fire`);
            if (ctrl.fireHoldMode === 'instant') {
              this._send(() => this.api.keymapTap(serial, pt.x, pt.y, 5, pt.width, pt.height));
            } else {
              // Release regular aim finger while firing so Fire button dragging controls aim 1:1.
              if (this.aimState) {
                this.aimState.pendingDx = 0;
                this.aimState.pendingDy = 0;
                if (this.aimState.fingerDown) {
                  const aimX = this.aimState.currentX;
                  const aimY = this.aimState.currentY;
                  this.aimState.fingerDown = false;
                  this._send(() => this.api.keymapTouchUp(serial, aimX, aimY, legacy, 2, pt.width, pt.height));
                }
              }
              this.aimFireState = {
                control: ctrl,
                fingerDown: true,
                currentX: pt.x,
                currentY: pt.y,
                accumX: 0,
                accumY: 0,
                pendingDx: 0,
                pendingDy: 0,
                width: pt.width,
                height: pt.height
              };
              this._send(() => this.api.keymapTouchDown(serial, pt.x, pt.y, legacy, 5, pt.width, pt.height));
            }
          }
          continue;
        }
        if (ctrl.scopeKey === code) {
          const pt = this._toScreen(ctrl.scopeX ?? 0.94, ctrl.scopeY ?? 0.49);
          if (pt) {
            this.activeIds.add(`${ctrl.id}:scope`);
            if (ctrl.scopeHoldMode === 'instant') {
              this._send(() => this.api.keymapTap(serial, pt.x, pt.y, 4, pt.width, pt.height));
            } else {
              this.aimScopePt = pt;
              this._send(() => this.api.keymapTouchDown(serial, pt.x, pt.y, legacy, 4, pt.width, pt.height));
            }
          }
          continue;
        }
      }

      if (ctrl.type === 'joystick') {
        const dirKey =
          ctrl.upKey === code ? 'up' :
          ctrl.downKey === code ? 'down' :
          ctrl.leftKey === code ? 'left' :
          ctrl.rightKey === code ? 'right' : null;
        if (dirKey) {
          this._updateJoystick(ctrl, dirKey, true);
        }
        continue;
      }

      if (ctrl.type === 'dpad') {
        const dirKey =
          ctrl.upKey === code ? 'up' :
          ctrl.downKey === code ? 'down' :
          ctrl.leftKey === code ? 'left' :
          ctrl.rightKey === code ? 'right' : null;
        if (dirKey) {
          this._updateDpad(ctrl, dirKey, true);
        }
        continue;
      }

      if (ctrl.type === 'skill') {
        if (ctrl.cancelKey && ctrl.cancelKey === code && this.skillStates.has(ctrl.id)) {
          const st = this.skillStates.get(ctrl.id);
          this.skillStates.delete(ctrl.id);
          this.activeIds.delete(ctrl.id);
          this._send(async () => {
            await this.api.keymapTouchMove(serial, st.originX, st.originY, legacy, st.pointerId, st.width, st.height);
            await this.api.keymapTouchUp(serial, st.originX, st.originY, legacy, st.pointerId, st.width, st.height);
          });
          continue;
        }
        if (ctrl.key === code && !this.skillStates.has(ctrl.id)) {
          const pt = this._toScreen(ctrl.x, ctrl.y);
          if (!pt) continue;
          const pid = this._getSkillPointerId(ctrl.id);
          if (ctrl.activationMode === 'quick') {
            this.activeIds.add(ctrl.id);
            this._send(() => this.api.keymapTap(serial, pt.x, pt.y, pid, pt.width, pt.height));
            continue;
          }
          const radiusPx = Math.max(20, Math.round((ctrl.radius || 0.14) * Math.min(pt.width, pt.height)));
          this.activeIds.add(ctrl.id);
          this.activeTouchOwner = ctrl.id;
          this.skillStates.set(ctrl.id, {
            control: ctrl,
            pointerId: pid,
            originX: pt.x,
            originY: pt.y,
            currentX: pt.x,
            currentY: pt.y,
            dx: 0,
            dy: 0,
            width: pt.width,
            height: pt.height,
            radiusPx,
            anchorClientX: this.lastCursorPos?.clientX ?? null,
            anchorClientY: this.lastCursorPos?.clientY ?? null,
            cancelled: false
          });
          this._send(() => this.api.keymapTouchDown(serial, pt.x, pt.y, legacy, pid, pt.width, pt.height));
        }
        continue;
      }

      if (ctrl.key !== code) continue;

      if (ctrl.type === 'tap') {
        const pt = this._toScreen(ctrl.x, ctrl.y);
        if (!pt) continue;
        const pid = this._getTapPointerId(ctrl.id);
        this.activeIds.add(ctrl.id);
        if (ctrl.holdMode === 'instant') {
          this._send(() => this.api.keymapTap(serial, pt.x, pt.y, pid, pt.width, pt.height));
        } else {
          this.tapHeldCoords.set(ctrl.id, { ...pt, pid });
          this.activeTouchOwner = ctrl.id;
          this._send(() => this.api.keymapTouchDown(serial, pt.x, pt.y, legacy, pid, pt.width, pt.height));
        }
      } else if (ctrl.type === 'crazyTap') {
        const pt = this._toScreen(ctrl.x, ctrl.y);
        if (!pt || this.crazyTimers.has(ctrl.id)) continue;
        const pid = this._getTapPointerId(ctrl.id);
        this.activeIds.add(ctrl.id);
        this._send(() => this.api.keymapTap(serial, pt.x, pt.y, pid, pt.width, pt.height));
        const intervalMs = Math.max(33, Math.round(1000 / (ctrl.cps || 10)));
        const timer = setInterval(() => {
          const livePt = this._toScreen(ctrl.x, ctrl.y);
          const liveSerial = this.getSerial();
          if (livePt && liveSerial) {
            this._send(() => this.api.keymapTap(liveSerial, livePt.x, livePt.y, pid, livePt.width, livePt.height));
          }
        }, intervalMs);
        this.crazyTimers.set(ctrl.id, timer);
      } else if (ctrl.type === 'swipe') {
        const from = this._toScreen(ctrl.x, ctrl.y);
        const to = this._toScreen(ctrl.endX, ctrl.endY);
        if (!from || !to) continue;
        this.activeIds.add(ctrl.id);
        this._send(() => this.api.keymapSwipe(serial, from.x, from.y, to.x, to.y, ctrl.duration || 220, from.width, from.height));
      } else if (ctrl.type === 'macro') {
        this._runMacro(ctrl);
      }
    }

    this._notifyActive();
    return true;
  }

  _handleInputUp(code) {
    this.heldKeys.delete(code);
    const profile = this.getProfile();
    const serial = this.getSerial();
    if (!profile) return true;

    const legacy = this.getLegacyFallback();

    for (const ctrl of profile.controls) {
      if (ctrl.type === 'aim') {
        if (ctrl.freeLookKey === code) {
          this._stopFreeLook();
          continue;
        }
        if (ctrl.fireKey === code) {
          this.activeIds.delete(`${ctrl.id}:fire`);
          if (this.aimFireState && serial) {
            const st = this.aimFireState;
            this.aimFireState = null;
            this._send(() => this.api.keymapTouchUp(serial, st.currentX, st.currentY, legacy, 5, st.width, st.height));
          }
          continue;
        }
        if (ctrl.scopeKey === code) {
          this.activeIds.delete(`${ctrl.id}:scope`);
          if (this.aimScopePt && serial) {
            const pt = this.aimScopePt;
            this.aimScopePt = null;
            this._send(() => this.api.keymapTouchUp(serial, pt.x, pt.y, legacy, 4, pt.width, pt.height));
          }
          continue;
        }
      }

      if (ctrl.type === 'joystick') {
        const dirKey =
          ctrl.upKey === code ? 'up' :
          ctrl.downKey === code ? 'down' :
          ctrl.leftKey === code ? 'left' :
          ctrl.rightKey === code ? 'right' : null;
        if (dirKey) {
          this._updateJoystick(ctrl, dirKey, false);
        }
        continue;
      }

      if (ctrl.type === 'dpad') {
        const dirKey =
          ctrl.upKey === code ? 'up' :
          ctrl.downKey === code ? 'down' :
          ctrl.leftKey === code ? 'left' :
          ctrl.rightKey === code ? 'right' : null;
        if (dirKey) {
          this._updateDpad(ctrl, dirKey, false);
        }
        continue;
      }

      if (ctrl.type === 'skill') {
        if (ctrl.key === code) {
          this.activeIds.delete(ctrl.id);
          const st = this.skillStates.get(ctrl.id);
          if (st) {
            this.skillStates.delete(ctrl.id);
            if (serial && !st.cancelled) {
              this._send(() => this.api.keymapTouchUp(serial, st.currentX, st.currentY, legacy, st.pointerId, st.width, st.height));
            }
          }
        }
        continue;
      }

      if (ctrl.key !== code) continue;

      if (ctrl.type === 'tap') {
        this.activeIds.delete(ctrl.id);
        const pt = this.tapHeldCoords.get(ctrl.id);
        if (pt && serial) {
          this.tapHeldCoords.delete(ctrl.id);
          this._send(() => this.api.keymapTouchUp(serial, pt.x, pt.y, legacy, pt.pid ?? 3, pt.width, pt.height));
        }
      } else if (ctrl.type === 'crazyTap') {
        this.activeIds.delete(ctrl.id);
        const timer = this.crazyTimers.get(ctrl.id);
        if (timer) {
          clearInterval(timer);
          this.crazyTimers.delete(ctrl.id);
        }
      } else if (ctrl.type === 'swipe') {
        this.activeIds.delete(ctrl.id);
      }
    }

    this._notifyActive();
    return true;
  }

  _updateJoystick(ctrl, dirKey, pressed) {
    const serial = this.getSerial();
    const center = this._toScreen(ctrl.x, ctrl.y);
    if (!serial || !center) return;

    const legacy = this.getLegacyFallback();
    let state = this.joystickStates.get(ctrl.id);
    if (!state) {
      state = {
        dirs: { up: false, down: false, left: false, right: false },
        fingerDown: false,
        currentX: center.x,
        currentY: center.y
      };
      this.joystickStates.set(ctrl.id, state);
    }

    state.dirs[dirKey] = pressed;
    const anyHeld = state.dirs.up || state.dirs.down || state.dirs.left || state.dirs.right;

    if (!anyHeld) {
      this.activeIds.delete(ctrl.id);
      if (state.fingerDown) {
        state.fingerDown = false;
        const upX = state.currentX;
        const upY = state.currentY;
        state.currentX = center.x;
        state.currentY = center.y;
        this._send(() => this.api.keymapTouchUp(serial, upX, upY, legacy, 1, center.width, center.height));
      }
      this._notifyActive();
      return;
    }

    this.activeIds.add(ctrl.id);
    const radiusPx = Math.max(24, Math.round((ctrl.radius || 0.11) * Math.min(center.width, center.height)));
    const target = computeJoystickPoint(center.x, center.y, radiusPx, state.dirs, center.width, center.height);
    const wasDown = state.fingerDown;
    const fromX = wasDown ? state.currentX : center.x;
    const fromY = wasDown ? state.currentY : center.y;
    const steps = clamp(Number(ctrl.steps) || 4, 1, 10);

    state.fingerDown = true;
    state.currentX = target.x;
    state.currentY = target.y;
    this.activeTouchOwner = ctrl.id;

    this._send(async () => {
      if (!wasDown) {
        await this.api.keymapTouchDown(serial, center.x, center.y, legacy, 1, center.width, center.height);
      }
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const ix = Math.round(fromX + (target.x - fromX) * t);
        const iy = Math.round(fromY + (target.y - fromY) * t);
        await this.api.keymapTouchMove(serial, ix, iy, legacy, 1, center.width, center.height);
      }
    });
    this._notifyActive();
  }

  _updateDpad(ctrl, dirKey, pressed) {
    const serial = this.getSerial();
    const center = this._toScreen(ctrl.x, ctrl.y);
    if (!serial || !center) return;

    const legacy = this.getLegacyFallback();
    let state = this.dpadStates.get(ctrl.id);
    if (!state) {
      state = {
        dirs: { up: false, down: false, left: false, right: false },
        order: [],
        fingerDown: false,
        currentX: center.x,
        currentY: center.y,
        queue: Promise.resolve()
      };
      this.dpadStates.set(ctrl.id, state);
    }

    state.dirs[dirKey] = pressed;
    state.order = state.order.filter(k => k !== dirKey);
    if (pressed) {
      state.order.push(dirKey);
    }

    const activeDirs = ctrl.diagonal === false
      ? {
          up: state.order[state.order.length - 1] === 'up',
          down: state.order[state.order.length - 1] === 'down',
          left: state.order[state.order.length - 1] === 'left',
          right: state.order[state.order.length - 1] === 'right'
        }
      : state.dirs;

    const anyHeld = activeDirs.up || activeDirs.down || activeDirs.left || activeDirs.right;

    if (!anyHeld) {
      this.activeIds.delete(ctrl.id);
      if (state.fingerDown) {
        state.fingerDown = false;
        const upX = state.currentX;
        const upY = state.currentY;
        state.currentX = center.x;
        state.currentY = center.y;
        const nextTask = state.queue.then(() => this.api.keymapTouchUp(serial, upX, upY, legacy, 10, center.width, center.height));
        state.queue = nextTask.catch(() => {});
        this._send(() => nextTask);
      }
      this._notifyActive();
      return;
    }

    this.activeIds.add(ctrl.id);
    const radiusPx = Math.max(24, Math.round((ctrl.radius || 0.11) * Math.min(center.width, center.height)));
    const target = computeJoystickPoint(center.x, center.y, radiusPx, activeDirs, center.width, center.height);
    const wasDown = state.fingerDown;
    const fromX = wasDown ? state.currentX : center.x;
    const fromY = wasDown ? state.currentY : center.y;
    const steps = clamp(Number(ctrl.steps) || 4, 1, 10);

    state.fingerDown = true;
    state.currentX = target.x;
    state.currentY = target.y;
    this.activeTouchOwner = ctrl.id;

    const nextTask = state.queue.then(async () => {
      if (!wasDown) {
        await this.api.keymapTouchDown(serial, center.x, center.y, legacy, 10, center.width, center.height);
      }
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const ix = Math.round(fromX + (target.x - fromX) * t);
        const iy = Math.round(fromY + (target.y - fromY) * t);
        await this.api.keymapTouchMove(serial, ix, iy, legacy, 10, center.width, center.height);
      }
    });
    state.queue = nextTask.catch(() => {});
    this._send(() => nextTask);
    this._notifyActive();
  }

  _toggleAimLock(ctrl) {
    if (this.aimState?.locked) {
      this._disengageAim(true);
      return;
    }
    const target = this.getPointerLockElement();
    if (!target) return;
    this.aimState = {
      locked: true,
      control: ctrl,
      fingerDown: false,
      currentX: 0,
      currentY: 0,
      accumX: 0,
      accumY: 0,
      pendingDx: 0,
      pendingDy: 0
    };
    this.activeIds.add(ctrl.id);
    this._notifyActive();
    this.onAimLockChange(true);
    try {
      target.requestPointerLock?.();
    } catch {
      /* Pointer lock may reject if browser blocks it; aim still falls back cleanly */
    }
  }

  _disengageAim(exitLock = true) {
    const prev = this.aimState;
    this.aimState = null;
    if (this.aimRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.aimRafId);
      this.aimRafId = 0;
    }
    if (prev?.control) {
      this.activeIds.delete(prev.control.id);
      this.activeIds.delete(`${prev.control.id}:fire`);
    }
    const serial = this.getSerial();
    const legacy = this.getLegacyFallback();
    const size = this.getScreenSize();
    if (this.aimFireState && serial) {
      const st = this.aimFireState;
      this.aimFireState = null;
      this.heldKeys.delete(st.control?.fireKey);
      this._send(() => this.api.keymapTouchUp(serial, st.currentX, st.currentY, legacy, 5, st.width, st.height));
    }
    if (prev?.fingerDown && serial) {
      this._send(() => this.api.keymapTouchUp(serial, prev.currentX, prev.currentY, legacy, 2, size?.width, size?.height));
    }
    if (exitLock && typeof document !== 'undefined' && document.pointerLockElement) {
      try { document.exitPointerLock?.(); } catch { /* ignore */ }
    }
    this._notifyActive();
    this.onAimLockChange(false);
  }

  _startFreeLook(ctrl) {
    if (this.freeLookState?.active) return;
    const anchor = this._toScreen(ctrl.freeLookX ?? 0.69, ctrl.freeLookY ?? 0.43);
    const serial = this.getSerial();
    const legacy = this.getLegacyFallback();
    if (this.aimState) {
      this.aimState.pendingDx = 0;
      this.aimState.pendingDy = 0;
      if (this.aimState.fingerDown && serial && anchor) {
        const aimX = this.aimState.currentX;
        const aimY = this.aimState.currentY;
        this.aimState.fingerDown = false;
        this._send(() => this.api.keymapTouchUp(serial, aimX, aimY, legacy, 2, anchor.width, anchor.height));
      }
    }
    const startedLock = Boolean(!this.aimState?.locked && this.getPointerLockElement());
    this.freeLookState = {
      active: true,
      control: ctrl,
      fingerDown: Boolean(anchor && serial),
      currentX: anchor?.x || 0,
      currentY: anchor?.y || 0,
      accumX: 0,
      accumY: 0,
      remX: 0,
      remY: 0,
      lastTs: 0,
      rafId: 0,
      startedLock
    };
    if (anchor && serial) {
      this._send(() => this.api.keymapTouchDown(serial, anchor.x, anchor.y, legacy, 3, anchor.width, anchor.height));
    }
    this.activeIds.add(`${ctrl.id}:freelook`);
    if (startedLock) {
      try { this.getPointerLockElement()?.requestPointerLock?.(); } catch { /* ignore */ }
    }
    this._notifyActive();
  }

  _stopFreeLook(exitLock = true) {
    const prev = this.freeLookState;
    if (!prev) return;
    this.freeLookState = null;
    if (prev.rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(prev.rafId);
    }
    this.activeIds.delete(`${prev.control.id}:freelook`);
    const serial = this.getSerial();
    const legacy = this.getLegacyFallback();
    const size = this.getScreenSize();
    if (prev.fingerDown && serial) {
      if (size?.width && size?.height && (Math.abs(prev.remX) >= 0.5 || Math.abs(prev.remY) >= 0.5)) {
        const anchor = this._toScreen(prev.control.freeLookX ?? 0.69, prev.control.freeLookY ?? 0.43);
        if (anchor) {
          this._processLookDelta(prev, anchor.x, anchor.y, 3, prev.remX, prev.remY, prev.control, serial, size, legacy, { allowRecenter: false });
        }
      }
      this._send(() => this.api.keymapTouchUp(serial, prev.currentX, prev.currentY, legacy, 3, size?.width, size?.height));
    }
    if (exitLock && prev.startedLock && typeof document !== 'undefined' && document.pointerLockElement) {
      try { document.exitPointerLock?.(); } catch { /* ignore */ }
    }
    this._notifyActive();
  }

  _runMacro(ctrl) {
    const serial = this.getSerial();
    if (!serial || this.macroRunning.has(ctrl.id)) return;
    this.macroRunning.add(ctrl.id);
    this.activeIds.add(ctrl.id);
    this._notifyActive();

    this._send(async () => {
      try {
        for (const step of ctrl.steps || []) {
          if (!this.getSerial()) break;
          if (step.action === 'sleep') {
            await new Promise(resolve => setTimeout(resolve, clamp(Number(step.ms) || 100, 20, 5000)));
          } else if (step.action === 'swipe') {
            const from = this._toScreen(step.x, step.y);
            const to = this._toScreen(step.endX, step.endY);
            if (from && to) {
              await this.api.keymapSwipe(serial, from.x, from.y, to.x, to.y, step.duration || 200, from.width, from.height);
            }
          } else {
            const pt = this._toScreen(step.x, step.y);
            if (pt) {
              await this.api.keymapTap(serial, pt.x, pt.y, 9, pt.width, pt.height);
            }
          }
        }
      } finally {
        this.macroRunning.delete(ctrl.id);
        this.activeIds.delete(ctrl.id);
        this._notifyActive();
      }
    });
  }

  releaseAll() {
    const serial = this.getSerial();
    const legacy = this.getLegacyFallback();

    if (this.aimRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.aimRafId);
      this.aimRafId = 0;
    }

    for (const timer of this.crazyTimers.values()) {
      clearInterval(timer);
    }
    this.crazyTimers.clear();

    if (serial) {
      const size = this.getScreenSize();
      if (this.aimFireState) {
        const st = this.aimFireState;
        this.aimFireState = null;
        this._send(() => this.api.keymapTouchUp(serial, st.currentX, st.currentY, legacy, 5, st.width, st.height));
      }
      if (this.aimScopePt) {
        const pt = this.aimScopePt;
        this.aimScopePt = null;
        this._send(() => this.api.keymapTouchUp(serial, pt.x, pt.y, legacy, 4, pt.width, pt.height));
      }
      for (const pt of this.tapHeldCoords.values()) {
        this._send(() => this.api.keymapTouchUp(serial, pt.x, pt.y, legacy, pt.pid ?? 3, pt.width ?? size?.width, pt.height ?? size?.height));
      }
      for (const state of this.joystickStates.values()) {
        if (state.fingerDown) {
          this._send(() => this.api.keymapTouchUp(serial, state.currentX, state.currentY, legacy, 1, size?.width, size?.height));
        }
      }
      for (const state of this.dpadStates.values()) {
        if (state.fingerDown) {
          state.queue = state.queue.then(() => this.api.keymapTouchUp(serial, state.currentX, state.currentY, legacy, 10, size?.width, size?.height));
          this._send(() => state.queue);
        }
      }
      for (const st of this.skillStates.values()) {
        this._send(() => this.api.keymapTouchUp(serial, st.originX, st.originY, legacy, st.pointerId, st.width, st.height));
      }
    }

    this.tapHeldCoords.clear();
    this.joystickStates.clear();
    this.dpadStates.clear();
    this.skillStates.clear();
    this.lastCursorPos = null;
    this.heldKeys.clear();
    if (this.freeLookState) {
      this._stopFreeLook();
    }
    if (this.aimState) {
      this._disengageAim(true);
    }
    this.activeIds.clear();
    this._notifyActive();
  }
}
