export const CONTROL_META = {
  tap: { label: 'Single Tap', short: 'TAP', color: '#3d5de0' },
  crazyTap: { label: 'Rapid Tap', short: 'TURBO', color: '#d97706' },
  joystick: { label: 'Joystick (WASD)', short: 'JOY', color: '#059669' },
  aim: { label: 'FPS Mouse Aim', short: 'AIM', color: '#dc2626' },
  swipe: { label: 'Swipe Gesture', short: 'SWIPE', color: '#7c3aed' },
  macro: { label: 'Macro Sequence', short: 'MACRO', color: '#0284c7' }
};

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
