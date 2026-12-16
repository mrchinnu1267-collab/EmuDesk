const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const CONTROL_TYPES = new Set(['tap', 'crazyTap', 'joystick', 'dpad', 'aim', 'swipe', 'skill', 'macro']);
const CROSSHAIR_STYLES = new Set(['cross', 'dot', 'circle']);
const GAMEPAD_STICK_MODES = new Set(['joystick', 'dpad', 'disabled']);
const GAMEPAD_RIGHT_STICK_MODES = new Set(['aim', 'skill', 'disabled']);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizedCoord(value, fallback = 0.5) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return clamp(Math.round(num * 10000) / 10000, 0, 1);
}

function cleanKeyCode(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 32 || /[^\w+-]/.test(trimmed)) return fallback;
  return trimmed;
}

function cleanLabel(value, fallback = 'Control') {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, 48);
  return trimmed || fallback;
}

function sanitizeControl(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const type = CONTROL_TYPES.has(raw.type) ? raw.type : 'tap';
  const id = typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id)
    ? raw.id
    : `ctrl-${type}-${index + 1}`;
  const base = {
    id,
    type,
    label: cleanLabel(raw.label, type),
    x: normalizedCoord(raw.x, 0.5),
    y: normalizedCoord(raw.y, 0.5)
  };

  switch (type) {
    case 'tap':
      return {
        ...base,
        key: cleanKeyCode(raw.key, 'Space'),
        holdMode: raw.holdMode === 'instant' ? 'instant' : 'hold'
      };
    case 'crazyTap':
      return {
        ...base,
        key: cleanKeyCode(raw.key, 'KeyF'),
        cps: clamp(Math.round(Number(raw.cps) || 10), 1, 30)
      };
    case 'joystick':
      return {
        ...base,
        upKey: cleanKeyCode(raw.upKey, 'KeyW'),
        downKey: cleanKeyCode(raw.downKey, 'KeyS'),
        leftKey: cleanKeyCode(raw.leftKey, 'KeyA'),
        rightKey: cleanKeyCode(raw.rightKey, 'KeyD'),
        radius: clamp(normalizedCoord(raw.radius, 0.12), 0.04, 0.35),
        steps: clamp(Math.round(Number(raw.steps) || 4), 1, 10)
      };
    case 'aim':
      return {
        ...base,
        toggleKey: cleanKeyCode(raw.toggleKey, 'Backquote'),
        fireKey: cleanKeyCode(raw.fireKey, 'MouseLeft'),
        fireX: normalizedCoord(raw.fireX, 0.73),
        fireY: normalizedCoord(raw.fireY, 0.76),
        fireHoldMode: raw.fireHoldMode === 'instant' ? 'instant' : 'hold',
        scopeKey: cleanKeyCode(raw.scopeKey, 'MouseRight'),
        scopeX: normalizedCoord(raw.scopeX, 0.94),
        scopeY: normalizedCoord(raw.scopeY, 0.49),
        scopeHoldMode: raw.scopeHoldMode === 'instant' ? 'instant' : 'hold',
        freeLookKey: cleanKeyCode(raw.freeLookKey, 'AltLeft'),
        freeLookX: normalizedCoord(raw.freeLookX, 0.69),
        freeLookY: normalizedCoord(raw.freeLookY, 0.43),
        sensitivityX: clamp(Number(raw.sensitivityX) || 1.2, 0.1, 8),
        sensitivityY: clamp(Number(raw.sensitivityY) || 1.0, 0.1, 8),
        invertY: Boolean(raw.invertY),
        lookRadius: clamp(normalizedCoord(raw.lookRadius, 0.22), 0.08, 0.45),
        autoRecenter: raw.autoRecenter !== false
      };
    case 'swipe':
      return {
        ...base,
        key: cleanKeyCode(raw.key, 'KeyQ'),
        endX: normalizedCoord(raw.endX, clamp(base.x + 0.15, 0, 1)),
        endY: normalizedCoord(raw.endY, base.y),
        duration: clamp(Math.round(Number(raw.duration) || 220), 40, 3000)
      };
    case 'dpad':
      return {
        ...base,
        upKey: cleanKeyCode(raw.upKey, 'ArrowUp'),
        downKey: cleanKeyCode(raw.downKey, 'ArrowDown'),
        leftKey: cleanKeyCode(raw.leftKey, 'ArrowLeft'),
        rightKey: cleanKeyCode(raw.rightKey, 'ArrowRight'),
        radius: clamp(normalizedCoord(raw.radius, 0.11), 0.04, 0.35),
        diagonal: raw.diagonal !== false,
        steps: clamp(Math.round(Number(raw.steps) || 4), 1, 10)
      };
    case 'skill':
      return {
        ...base,
        key: cleanKeyCode(raw.key, 'KeyQ'),
        cancelKey: cleanKeyCode(raw.cancelKey, ''),
        radius: clamp(normalizedCoord(raw.radius, 0.14), 0.04, 0.38),
        sensitivity: clamp(Number(raw.sensitivity) || 1.2, 0.2, 5),
        activationMode: raw.activationMode === 'quick' ? 'quick' : 'hold'
      };
    case 'macro': {
      const rawSteps = Array.isArray(raw.steps) ? raw.steps.slice(0, 24) : [];
      const steps = rawSteps
        .map(step => {
          if (!step || typeof step !== 'object') return null;
          if (step.action === 'sleep') {
            return {
              action: 'sleep',
              ms: clamp(Math.round(Number(step.ms) || 120), 20, 5000)
            };
          }
          if (step.action === 'swipe') {
            return {
              action: 'swipe',
              x: normalizedCoord(step.x, 0.5),
              y: normalizedCoord(step.y, 0.5),
              endX: normalizedCoord(step.endX, 0.65),
              endY: normalizedCoord(step.endY, 0.5),
              duration: clamp(Math.round(Number(step.duration) || 200), 40, 3000)
            };
          }
          return {
            action: 'tap',
            x: normalizedCoord(step.x, 0.5),
            y: normalizedCoord(step.y, 0.5)
          };
        })
        .filter(Boolean);
      return {
        ...base,
        key: cleanKeyCode(raw.key, 'KeyM'),
        steps: steps.length ? steps : [{ action: 'tap', x: base.x, y: base.y }]
      };
    }
    default:
      return null;
  }
}

function sanitizeGamepadConfig(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawOffsets = raw.axisOffsets && typeof raw.axisOffsets === 'object' ? raw.axisOffsets : {};
  const rawMappings = Array.isArray(raw.buttonMappings) ? raw.buttonMappings.slice(0, 24) : [];
  const buttonMappings = rawMappings
    .map(entry => {
      if (!entry || typeof entry !== 'object') return null;
      if (entry.buttonIndex === null || entry.buttonIndex === undefined || entry.buttonIndex === '') return null;
      const buttonIndex = clamp(Math.round(Number(entry.buttonIndex)), 0, 16);
      if (!Number.isFinite(buttonIndex)) return null;
      const action = entry.action === 'key' ? 'key' : 'tap';
      return {
        buttonIndex,
        action,
        label: cleanLabel(entry.label, `Button ${buttonIndex}`),
        x: normalizedCoord(entry.x, 0.8),
        y: normalizedCoord(entry.y, 0.7),
        holdMode: entry.holdMode === 'instant' ? 'instant' : 'hold',
        key: cleanKeyCode(entry.key, 'Space')
      };
    })
    .filter(Boolean);

  return {
    enabled: raw.enabled !== false,
    deadZone: clamp(Number(raw.deadZone) || 0.15, 0.02, 0.5),
    sensitivity: clamp(Number(raw.sensitivity) || 1.3, 0.2, 4),
    leftStickMode: GAMEPAD_STICK_MODES.has(raw.leftStickMode) ? raw.leftStickMode : 'joystick',
    stickX: normalizedCoord(raw.stickX, 0.17),
    stickY: normalizedCoord(raw.stickY, 0.74),
    stickRadius: clamp(normalizedCoord(raw.stickRadius, 0.12), 0.04, 0.35),
    rightStickMode: GAMEPAD_RIGHT_STICK_MODES.has(raw.rightStickMode) ? raw.rightStickMode : 'aim',
    rightStickX: normalizedCoord(raw.rightStickX, 0.7),
    rightStickY: normalizedCoord(raw.rightStickY, 0.46),
    rightStickRadius: clamp(normalizedCoord(raw.rightStickRadius, 0.16), 0.05, 0.45),
    axisOffsets: {
      lx: clamp(Number(rawOffsets.lx) || 0, -0.3, 0.3),
      ly: clamp(Number(rawOffsets.ly) || 0, -0.3, 0.3),
      rx: clamp(Number(rawOffsets.rx) || 0, -0.3, 0.3),
      ry: clamp(Number(rawOffsets.ry) || 0, -0.3, 0.3)
    },
    buttonMappings
  };
}

function sanitizeProfile(raw, index = 0) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid keymap profile object.');
  }
  const id = typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id)
    ? raw.id
    : `profile-${Date.now()}-${index}`;
  const controls = Array.isArray(raw.controls)
    ? raw.controls.slice(0, 64).map((ctrl, idx) => sanitizeControl(ctrl, idx)).filter(Boolean)
    : [];
  const crosshairRaw = raw.crosshair && typeof raw.crosshair === 'object' ? raw.crosshair : {};
  const packageName = typeof raw.packageName === 'string' && /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(raw.packageName.trim())
    ? raw.packageName.trim()
    : '';
  const gamepad = raw.gamepad && typeof raw.gamepad === 'object' ? sanitizeGamepadConfig(raw.gamepad) : null;

  const result = {
    id,
    name: cleanLabel(raw.name, `Profile ${index + 1}`),
    packageName,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    crosshair: {
      enabled: Boolean(crosshairRaw.enabled),
      style: CROSSHAIR_STYLES.has(crosshairRaw.style) ? crosshairRaw.style : 'cross',
      color: typeof crosshairRaw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(crosshairRaw.color)
        ? crosshairRaw.color
        : '#22c55e',
      size: clamp(Math.round(Number(crosshairRaw.size) || 20), 8, 48)
    },
    controls
  };
  if (gamepad) {
    result.gamepad = gamepad;
  }
  return result;
}

function createDefaultProfiles() {
  const now = new Date().toISOString();
  return [
    sanitizeProfile({
      id: 'preset-freefire-hud',
      name: 'Free Fire Custom HUD',
      packageName: 'com.dts.freefireth',
      updatedAt: now,
      crosshair: { enabled: true, style: 'cross', color: '#22c55e', size: 18 },
      controls: [
        {
          id: 'ff-joystick',
          type: 'joystick',
          label: 'Move (WASD)',
          x: 0.24,
          y: 0.76,
          radius: 0.14,
          upKey: 'KeyW',
          downKey: 'KeyS',
          leftKey: 'KeyA',
          rightKey: 'KeyD',
          steps: 4
        },
        {
          id: 'ff-aim',
          type: 'aim',
          label: 'Camera Aim / Fire / Scope / Free Look',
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
          sensitivityX: 1.25,
          sensitivityY: 1.0,
          invertY: false,
          lookRadius: 0.16,
          autoRecenter: true
        },
        { id: 'ff-sprint', type: 'tap', label: 'Sprint', key: 'ShiftLeft', x: 0.25, y: 0.50, holdMode: 'instant' },
        { id: 'ff-jump', type: 'tap', label: 'Jump', key: 'Space', x: 0.94, y: 0.67, holdMode: 'instant' },
        { id: 'ff-crouch', type: 'tap', label: 'Crouch', key: 'KeyC', x: 0.92, y: 0.87, holdMode: 'instant' },
        { id: 'ff-prone', type: 'tap', label: 'Prone', key: 'KeyZ', x: 0.56, y: 0.16, holdMode: 'instant' },
        { id: 'ff-dodge', type: 'tap', label: 'Dash / Skill', key: 'KeyE', x: 0.58, y: 0.72, holdMode: 'instant' },
        { id: 'ff-medkit', type: 'tap', label: 'Medkit / Heal', key: 'Digit4', x: 0.10, y: 0.49, holdMode: 'instant' },
        { id: 'ff-bag', type: 'tap', label: 'Backpack', key: 'Tab', x: 0.10, y: 0.65, holdMode: 'instant' },
        { id: 'ff-reload', type: 'tap', label: 'Reload / Active Weapon', key: 'KeyR', x: 0.87, y: 0.13, holdMode: 'instant' },
        { id: 'ff-quick-switch', type: 'tap', label: 'Quick Switch / Exit', key: 'KeyQ', x: 0.75, y: 0.13, holdMode: 'instant' },
        { id: 'ff-weapon-1', type: 'tap', label: 'Weapon Slot 1', key: 'Digit1', x: 0.74, y: 0.30, holdMode: 'instant' },
        { id: 'ff-weapon-2', type: 'tap', label: 'Weapon Slot 2', key: 'Digit2', x: 0.84, y: 0.30, holdMode: 'instant' },
        { id: 'ff-weapon-3', type: 'tap', label: 'Weapon Slot 3 (Melee)', key: 'Digit3', x: 0.94, y: 0.30, holdMode: 'instant' },
        { id: 'ff-ping', type: 'tap', label: 'Ping / Mark', key: 'MouseMiddle', x: 0.64, y: 0.14, holdMode: 'instant' },
        { id: 'ff-map', type: 'tap', label: 'Minimap', key: 'KeyM', x: 0.08, y: 0.14, holdMode: 'instant' },
        { id: 'ff-emote', type: 'tap', label: 'Emotes', key: 'KeyB', x: 0.23, y: 0.09, holdMode: 'instant' },
        { id: 'ff-mic', type: 'tap', label: 'Voice Chat', key: 'KeyT', x: 0.67, y: 0.28, holdMode: 'instant' },
        { id: 'ff-settings', type: 'tap', label: 'Settings', key: 'F10', x: 0.95, y: 0.03, holdMode: 'instant' }
      ]
    }, 0),
    sanitizeProfile({
      id: 'preset-fps-shooter',
      name: 'FPS Shooter (WASD + Aim)',
      packageName: '',
      updatedAt: now,
      crosshair: { enabled: true, style: 'cross', color: '#22c55e', size: 20 },
      controls: [
        {
          id: 'fps-joystick',
          type: 'joystick',
          label: 'Move (WASD)',
          x: 0.17,
          y: 0.72,
          radius: 0.11,
          upKey: 'KeyW',
          downKey: 'KeyS',
          leftKey: 'KeyA',
          rightKey: 'KeyD',
          steps: 4
        },
        {
          id: 'fps-aim',
          type: 'aim',
          label: 'Mouse Aim',
          x: 0.65,
          y: 0.48,
          toggleKey: 'Backquote',
          fireKey: 'MouseLeft',
          fireX: 0.84,
          fireY: 0.72,
          sensitivityX: 1.25,
          sensitivityY: 1.0,
          invertY: false,
          lookRadius: 0.22,
          autoRecenter: true
        },
        { id: 'fps-jump', type: 'tap', label: 'Jump', key: 'Space', x: 0.9, y: 0.56, holdMode: 'hold' },
        { id: 'fps-crouch', type: 'tap', label: 'Crouch', key: 'KeyC', x: 0.83, y: 0.85, holdMode: 'hold' },
        { id: 'fps-reload', type: 'tap', label: 'Reload', key: 'KeyR', x: 0.74, y: 0.86, holdMode: 'instant' },
        { id: 'fps-scope', type: 'tap', label: 'Scope / ADS', key: 'MouseRight', x: 0.91, y: 0.42, holdMode: 'hold' }
      ]
    }, 0),
    sanitizeProfile({
      id: 'preset-moba-action',
      name: 'MOBA / Action (WASD + Skills)',
      packageName: '',
      updatedAt: now,
      crosshair: { enabled: false, style: 'dot', color: '#3b82f6', size: 16 },
      controls: [
        {
          id: 'moba-joystick',
          type: 'joystick',
          label: 'Move (WASD)',
          x: 0.16,
          y: 0.74,
          radius: 0.11,
          upKey: 'KeyW',
          downKey: 'KeyS',
          leftKey: 'KeyA',
          rightKey: 'KeyD',
          steps: 4
        },
        { id: 'moba-attack', type: 'crazyTap', label: 'Basic Attack', key: 'KeyJ', x: 0.87, y: 0.79, cps: 12 },
        { id: 'moba-skill-1', type: 'tap', label: 'Skill 1', key: 'KeyQ', x: 0.75, y: 0.83, holdMode: 'hold' },
        { id: 'moba-skill-2', type: 'tap', label: 'Skill 2', key: 'KeyE', x: 0.78, y: 0.67, holdMode: 'hold' },
        { id: 'moba-ult', type: 'tap', label: 'Ultimate', key: 'KeyR', x: 0.86, y: 0.59, holdMode: 'hold' }
      ]
    }, 1)
  ];
}

class KeymapStore {
  constructor(filePath) {
    this.filePath = filePath;
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) {
        const defaults = createDefaultProfiles();
        this.saveAll(defaults);
        return defaults;
      }
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      const list = Array.isArray(raw?.profiles) ? raw.profiles : Array.isArray(raw) ? raw : [];
      const sanitized = list.map((p, idx) => sanitizeProfile(p, idx));
      if (!sanitized.length) return createDefaultProfiles();
      if (!sanitized.some(p => p.id === 'preset-freefire-hud')) {
        const ffPreset = createDefaultProfiles()[0];
        sanitized.unshift(ffPreset);
        this.saveAll(sanitized);
      } else {
        const ff = sanitized.find(p => p.id === 'preset-freefire-hud');
        const ffAim = ff?.controls?.find(c => c.id === 'ff-aim');
        if (ffAim && ffAim.x === 0.56 && ffAim.lookRadius === 0.24) {
          ffAim.x = 0.68;
          ffAim.lookRadius = 0.16;
          this.saveAll(sanitized);
        }
      }
      return sanitized;
    } catch {
      const defaults = createDefaultProfiles();
      this.saveAll(defaults);
      return defaults;
    }
  }

  saveAll(profiles) {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify({ version: 1, profiles }, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  upsert(rawProfile) {
    const profiles = this.load();
    const clean = sanitizeProfile({ ...rawProfile, updatedAt: new Date().toISOString() }, profiles.length);
    const index = profiles.findIndex(p => p.id === clean.id);
    if (index >= 0) {
      profiles[index] = clean;
    } else {
      profiles.unshift(clean);
    }
    this.saveAll(profiles);
    return { profile: clean, profiles };
  }

  remove(profileId) {
    const profiles = this.load().filter(p => p.id !== profileId);
    const next = profiles.length ? profiles : createDefaultProfiles();
    this.saveAll(next);
    return next;
  }

  resetDefaults() {
    const defaults = createDefaultProfiles();
    this.saveAll(defaults);
    return defaults;
  }
}

/**
 * Computes the target Android screen coordinate for an 8-way virtual joystick.
 * Modeled on JoystickTouchPerformer's directionCoordinate circle projection.
 */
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
  const targetX = centerX + (dx / len) * radiusPx;
  const targetY = centerY + (dy / len) * radiusPx;
  return {
    x: clamp(Math.round(targetX), 0, Math.max(0, screenW - 1)),
    y: clamp(Math.round(targetY), 0, Math.max(0, screenH - 1))
  };
}

function interpolatePoints(fromX, fromY, toX, toY, steps = 4) {
  const count = clamp(Math.round(steps), 1, 20);
  const points = [];
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    points.push({
      x: Math.round(fromX + (toX - fromX) * t),
      y: Math.round(fromY + (toY - fromY) * t)
    });
  }
  return points;
}

/**
 * Computes relative mouse-look finger movement with sub-pixel accumulation and
 * edge recentering, modeled on MoveFingerWorker.movedRelative.
 */
function computeAimStep(state, dx, dy, options, screenW, screenH) {
  const sensX = Number(options.sensitivityX) || 1.0;
  const sensY = Number(options.sensitivityY) || 1.0;
  const invertFactor = options.invertY ? -1 : 1;

  const accumX = (state.accumX || 0) + dx * sensX;
  const accumY = (state.accumY || 0) + dy * sensY * invertFactor;

  const intX = Math.trunc(accumX);
  const intY = Math.trunc(accumY);
  const nextAccumX = accumX - intX;
  const nextAccumY = accumY - intY;

  if (intX === 0 && intY === 0) {
    return {
      moved: false,
      x: state.currentX,
      y: state.currentY,
      accumX: nextAccumX,
      accumY: nextAccumY,
      needsRecenter: false
    };
  }

  const maxX = Math.max(0, screenW - 1);
  const maxY = Math.max(0, screenH - 1);
  const rawNextX = state.currentX + intX;
  const rawNextY = state.currentY + intY;
  const clampedX = clamp(rawNextX, 0, maxX);
  const clampedY = clamp(rawNextY, 0, maxY);

  const radius = Math.max(32, Number(options.lookRadiusPx) || 180);
  const distFromAnchor = Math.hypot(clampedX - options.anchorX, clampedY - options.anchorY);
  const hitEdge = clampedX !== rawNextX || clampedY !== rawNextY || distFromAnchor >= radius;

  return {
    moved: true,
    x: clampedX,
    y: clampedY,
    accumX: nextAccumX,
    accumY: nextAccumY,
    needsRecenter: Boolean(options.autoRecenter && hitEdge)
  };
}

class AdbTouchSessionManager {
  constructor(getAdbPath, log = () => {}) {
    this.getAdbPath = getAdbPath;
    this.log = log;
    this.sessions = new Map();
  }

  _getOrCreateSession(serial) {
    const existing = this.sessions.get(serial);
    if (existing && existing.proc.exitCode === null && !existing.proc.killed) {
      return existing;
    }
    const adb = this.getAdbPath();
    const proc = spawn(adb, ['-s', serial, 'shell'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    const session = {
      serial,
      proc,
      supportsMotionevent: true,
      heldPoint: null,
      errorTail: ''
    };
    proc.stderr.on('data', chunk => {
      const text = chunk.toString();
      session.errorTail = (session.errorTail + text).slice(-500);
      if (/unknown command|invalid action|motionevent/i.test(text) && session.supportsMotionevent) {
        session.supportsMotionevent = false;
        this.log(`Device ${serial} does not support input motionevent; using tap/swipe fallback.`, 'warning');
      }
    });
    proc.stdout.on('data', chunk => {
      const text = chunk.toString();
      if (/unknown command|Error: Unknown command/i.test(text) && session.supportsMotionevent) {
        session.supportsMotionevent = false;
        this.log(`Device ${serial} fell back to tap/swipe input mode.`, 'warning');
      }
    });
    proc.on('exit', () => {
      if (this.sessions.get(serial) === session) {
        this.sessions.delete(serial);
      }
    });
    proc.on('error', err => {
      this.log(`Touch session error for ${serial}: ${err.message}`, 'warning');
      if (this.sessions.get(serial) === session) {
        this.sessions.delete(serial);
      }
    });
    this.sessions.set(serial, session);
    return session;
  }

  _writeCommand(serial, line) {
    const session = this._getOrCreateSession(serial);
    if (!session.proc.stdin.writable) {
      throw new Error(`ADB shell stdin is closed for ${serial}.`);
    }
    session.proc.stdin.write(`${line}\n`);
    return session;
  }

  touchDown(serial, x, y, legacyFallback = false) {
    const session = this._getOrCreateSession(serial);
    if (legacyFallback || !session.supportsMotionevent) {
      session.heldPoint = { x, y, startedAt: Date.now() };
      return { mode: 'fallback', down: true };
    }
    session.heldPoint = { x, y, startedAt: Date.now() };
    this._writeCommand(serial, `input motionevent DOWN ${x} ${y}`);
    return { mode: 'motionevent', down: true };
  }

  touchMove(serial, x, y, legacyFallback = false) {
    const session = this._getOrCreateSession(serial);
    if (legacyFallback || !session.supportsMotionevent) {
      const prev = session.heldPoint || { x, y };
      session.heldPoint = { x, y, startedAt: prev.startedAt || Date.now() };
      this._writeCommand(serial, `input swipe ${prev.x} ${prev.y} ${x} ${y} 45`);
      return { mode: 'fallback', moved: true };
    }
    session.heldPoint = { x, y, startedAt: session.heldPoint?.startedAt || Date.now() };
    this._writeCommand(serial, `input motionevent MOVE ${x} ${y}`);
    return { mode: 'motionevent', moved: true };
  }

  touchUp(serial, x, y, legacyFallback = false) {
    const session = this._getOrCreateSession(serial);
    const held = session.heldPoint;
    session.heldPoint = null;
    if (legacyFallback || !session.supportsMotionevent) {
      if (held && (held.x !== x || held.y !== y)) {
        const dur = clamp(Date.now() - (held.startedAt || Date.now()), 60, 400);
        this._writeCommand(serial, `input swipe ${held.x} ${held.y} ${x} ${y} ${dur}`);
      } else {
        this._writeCommand(serial, `input tap ${x} ${y}`);
      }
      return { mode: 'fallback', up: true };
    }
    this._writeCommand(serial, `input motionevent UP ${x} ${y}`);
    return { mode: 'motionevent', up: true };
  }

  tap(serial, x, y) {
    this._writeCommand(serial, `input tap ${x} ${y}`);
    return { tapped: true, x, y };
  }

  swipe(serial, x1, y1, x2, y2, duration = 220) {
    this._writeCommand(serial, `input swipe ${x1} ${y1} ${x2} ${y2} ${duration}`);
    return { swiped: true };
  }

  stopSession(serial) {
    const session = this.sessions.get(serial);
    if (!session) return false;
    try {
      if (session.heldPoint && session.supportsMotionevent && session.proc.stdin.writable) {
        session.proc.stdin.write(`input motionevent UP ${session.heldPoint.x} ${session.heldPoint.y}\n`);
      }
      session.proc.stdin.end('exit\n');
    } catch {
      /* ignore shutdown errors */
    }
    setTimeout(() => {
      if (session.proc.exitCode === null && !session.proc.killed) {
        session.proc.kill();
      }
    }, 250);
    this.sessions.delete(serial);
    return true;
  }

  stopAll() {
    for (const serial of [...this.sessions.keys()]) {
      this.stopSession(serial);
    }
  }
}

module.exports = {
  CONTROL_TYPES,
  CROSSHAIR_STYLES,
  KeymapStore,
  AdbTouchSessionManager,
  createDefaultProfiles,
  sanitizeControl,
  sanitizeGamepadConfig,
  sanitizeProfile,
  computeJoystickPoint,
  interpolatePoints,
  computeAimStep
};
