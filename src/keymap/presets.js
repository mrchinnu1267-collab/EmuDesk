export const CONTROL_META = {
  tap: { label: 'Single Tap', short: 'TAP', color: '#3d5de0' },
  crazyTap: { label: 'Rapid Tap', short: 'TURBO', color: '#d97706' },
  joystick: { label: 'Joystick (WASD)', short: 'JOY', color: '#059669' },
  dpad: { label: 'D-Pad', short: 'DPAD', color: '#0ea5e9' },
  aim: { label: 'FPS Mouse Aim', short: 'AIM', color: '#dc2626' },
  swipe: { label: 'Swipe Gesture', short: 'SWIPE', color: '#7c3aed' },
  skill: { label: 'Skill Cast (MOBA)', short: 'SKILL', color: '#ec4899' },
  macro: { label: 'Macro Sequence', short: 'MACRO', color: '#0284c7' }
};

export const GAMEPAD_BUTTON_LABELS = [
  'A / Cross (0)',
  'B / Circle (1)',
  'X / Square (2)',
  'Y / Triangle (3)',
  'LB / L1 (4)',
  'RB / R1 (5)',
  'LT / L2 (6)',
  'RT / R2 (7)',
  'Back / Select (8)',
  'Start / Menu (9)',
  'L3 / Left Stick (10)',
  'R3 / Right Stick (11)',
  'D-Pad Up (12)',
  'D-Pad Down (13)',
  'D-Pad Left (14)',
  'D-Pad Right (15)',
  'Home / Guide (16)'
];

export function formatGamepadButton(index) {
  const idx = Number(index);
  return GAMEPAD_BUTTON_LABELS[idx] || `Button ${idx}`;
}

export function createDefaultGamepadConfig() {
  return {
    enabled: true,
    deadZone: 0.15,
    sensitivity: 1.3,
    leftStickMode: 'joystick',
    stickX: 0.17,
    stickY: 0.74,
    stickRadius: 0.12,
    rightStickMode: 'aim',
    rightStickX: 0.7,
    rightStickY: 0.46,
    rightStickRadius: 0.16,
    axisOffsets: { lx: 0, ly: 0, rx: 0, ry: 0 },
    buttonMappings: [
      { buttonIndex: 0, action: 'tap', label: 'A (Jump / Confirm)', x: 0.9, y: 0.67, holdMode: 'hold', key: 'Space' },
      { buttonIndex: 1, action: 'tap', label: 'B (Crouch / Back)', x: 0.92, y: 0.85, holdMode: 'instant', key: 'KeyC' },
      { buttonIndex: 2, action: 'tap', label: 'X (Reload)', x: 0.85, y: 0.18, holdMode: 'instant', key: 'KeyR' },
      { buttonIndex: 7, action: 'tap', label: 'RT (Primary Action)', x: 0.78, y: 0.76, holdMode: 'hold', key: 'KeyJ' },
      { buttonIndex: 6, action: 'tap', label: 'LT (Aim / Scope)', x: 0.93, y: 0.49, holdMode: 'hold', key: 'KeyK' }
    ]
  };
}

export function formatKeyCode(code) {
  if (!code) return '?';
  if (code === 'MouseLeft') return 'LMB';
  if (code === 'MouseRight') return 'RMB';
  if (code === 'MouseMiddle') return 'MMB';
  if (code === 'Backquote') return '~';
  if (code === 'Space') return 'SPACE';
  if (code === 'Escape') return 'ESC';
  if (code === 'Enter') return 'ENTER';
  if (code === 'Backspace') return 'BKSP';
  if (code === 'Tab') return 'TAB';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  if (code === 'AltLeft' || code === 'AltRight') return 'ALT';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return code.slice(5).toUpperCase();
  return code.toUpperCase();
}

export function mouseButtonToCode(button) {
  if (button === 0) return 'MouseLeft';
  if (button === 1) return 'MouseMiddle';
  if (button === 2) return 'MouseRight';
  return `Mouse${button}`;
}

export function clamp01(value) {
  return Math.max(0, Math.min(1, Math.round(value * 10000) / 10000));
}

export function createControl(type, x = 0.5, y = 0.5) {
  const id = `ctrl-${type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const nx = clamp01(x);
  const ny = clamp01(y);

  switch (type) {
    case 'crazyTap':
      return { id, type, label: 'Rapid Tap', key: 'KeyF', x: nx, y: ny, cps: 10 };
    case 'joystick':
      return {
        id,
        type,
        label: 'Move (WASD)',
        x: nx,
        y: ny,
        radius: 0.11,
        upKey: 'KeyW',
        downKey: 'KeyS',
        leftKey: 'KeyA',
        rightKey: 'KeyD',
        steps: 4
      };
    case 'aim':
      return {
        id,
        type,
        label: 'Mouse Aim',
        x: nx,
        y: ny,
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
        lookRadius: 0.24,
        autoRecenter: true
      };
    case 'swipe':
      return {
        id,
        type,
        label: 'Swipe',
        key: 'KeyQ',
        x: nx,
        y: ny,
        endX: clamp01(nx + 0.14),
        endY: ny,
        duration: 220
      };
    case 'dpad':
      return {
        id,
        type,
        label: 'D-Pad',
        x: nx,
        y: ny,
        radius: 0.11,
        upKey: 'ArrowUp',
        downKey: 'ArrowDown',
        leftKey: 'ArrowLeft',
        rightKey: 'ArrowRight',
        diagonal: true,
        steps: 4
      };
    case 'skill':
      return {
        id,
        type,
        label: 'Skill Cast',
        key: 'KeyQ',
        cancelKey: 'Escape',
        x: nx,
        y: ny,
        radius: 0.14,
        sensitivity: 1.2,
        activationMode: 'hold'
      };
    case 'macro':
      return {
        id,
        type,
        label: 'Macro',
        key: 'KeyM',
        x: nx,
        y: ny,
        steps: [
          { action: 'tap', x: nx, y: ny },
          { action: 'sleep', ms: 120 },
          { action: 'tap', x: clamp01(nx + 0.08), y: ny }
        ]
      };
    case 'tap':
    default:
      return { id, type: 'tap', label: 'Tap', key: 'Space', x: nx, y: ny, holdMode: 'hold' };
  }
}

export function createBlankProfile(name = 'Custom Profile') {
  return {
    id: `profile-${Date.now().toString(36)}`,
    name,
    packageName: '',
    updatedAt: new Date().toISOString(),
    crosshair: { enabled: false, style: 'cross', color: '#22c55e', size: 20 },
    controls: []
  };
}
