const fs = require('node:fs');
const path = require('node:path');

const SUPPORTED_REFRESH_TARGETS = ['auto', 60, 75, 90, 120, 144, 164, 165];
const PREFERRED_REFRESH_HZ = 144;
const MAX_REFRESH_HZ = 164;

function normalizeRefreshHz(rawHz) {
  const num = Number(rawHz);
  if (!Number.isFinite(num) || num <= 0) return 60;
  return Math.round(num);
}

function buildDisplaySnapshot(rawDisplays = [], primaryId = null, activeDisplayId = null) {
  const displays = (Array.isArray(rawDisplays) ? rawDisplays : []).map((d, idx) => {
    const id = d.id ?? idx;
    const width = Number(d.bounds?.width ?? d.size?.width ?? d.width) || 1920;
    const height = Number(d.bounds?.height ?? d.size?.height ?? d.height) || 1080;
    const scaleFactor = Number(d.scaleFactor) || 1;
    const refreshHz = normalizeRefreshHz(d.displayFrequency ?? d.refreshHz ?? 60);
    const maxSupportedHz = Math.min(165, Math.max(60, refreshHz));
    const availableModes = [60, 75, 90, 120, 144, 164, 165].filter(hz => hz <= maxSupportedHz);
    if (!availableModes.includes(refreshHz) && refreshHz >= 60 && refreshHz <= 165) {
      availableModes.push(refreshHz);
      availableModes.sort((a, b) => a - b);
    }

    return {
      id,
      label: d.label || `Display ${idx + 1}`,
      width,
      height,
      physicalWidth: Math.round(width * scaleFactor),
      physicalHeight: Math.round(height * scaleFactor),
      scaleFactor,
      refreshHz,
      maxSupportedHz,
      availableModes,
      isPrimary: primaryId !== null ? id === primaryId : idx === 0,
      isActive: activeDisplayId !== null ? id === activeDisplayId : (primaryId !== null ? id === primaryId : idx === 0),
      bounds: d.bounds || { x: 0, y: 0, width, height }
    };
  });

  const active = displays.find(d => d.isActive) || displays.find(d => d.isPrimary) || displays[0] || {
    id: 0,
    label: 'Primary Display',
    width: 1920,
    height: 1080,
    physicalWidth: 1920,
    physicalHeight: 1080,
    scaleFactor: 1,
    refreshHz: 60,
    maxSupportedHz: 60,
    availableModes: [60],
    isPrimary: true,
    isActive: true,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 }
  };

  return {
    displays,
    activeDisplay: active,
    primaryHz: active.refreshHz,
    maxDetectedHz: displays.reduce((max, d) => Math.max(max, d.refreshHz), active.refreshHz)
  };
}

/**
 * Resolves a refresh-rate target against actual monitor capabilities.
 * Never claims a refresh rate higher than the monitor reports and never mutates OS settings.
 */
function resolveRefreshTarget(requestedMode = 'auto', activeDisplay = { refreshHz: 60 }) {
  const actualHz = normalizeRefreshHz(activeDisplay?.refreshHz || 60);
  const cappedMax = Math.min(MAX_REFRESH_HZ, actualHz);

  if (requestedMode === 'auto' || requestedMode === undefined || requestedMode === null) {
    const autoTarget = actualHz >= PREFERRED_REFRESH_HZ
      ? Math.min(MAX_REFRESH_HZ, actualHz)
      : actualHz;
    return {
      mode: 'auto',
      requestedHz: autoTarget,
      effectiveHz: Math.min(autoTarget, actualHz),
      monitorHz: actualHz,
      cappedByMonitor: actualHz < PREFERRED_REFRESH_HZ,
      supported: true
    };
  }

  const parsed = Number(requestedMode);
  if (!Number.isInteger(parsed) || !SUPPORTED_REFRESH_TARGETS.includes(parsed)) {
    throw new Error(`Unsupported refresh rate mode: ${requestedMode}. Supported values: auto, 60, 75, 90, 120, 144, 164, 165.`);
  }

  if (parsed > actualHz) {
    throw new Error(
      `Requested ${parsed} Hz exceeds active display refresh rate (${actualHz} Hz). Select ${cappedMax} Hz or Auto.`
    );
  }

  return {
    mode: parsed,
    requestedHz: parsed,
    effectiveHz: Math.min(parsed, actualHz),
    monitorHz: actualHz,
    cappedByMonitor: false,
    supported: true
  };
}

/**
 * Resolves emulator FPS target (60..120 FPS) constrained cleanly by hardware & monitor Hz.
 */
function resolveEmulatorFpsTarget(requestedFps = 60, activeDisplayHz = 60, profileId = 'balanced') {
  const monitorHz = normalizeRefreshHz(activeDisplayHz);
  const validTargets = [60, 90, 120];
  let target = 60;

  if (requestedFps === 'auto') {
    if (profileId === 'performance' && monitorHz >= 120) target = 120;
    else if (monitorHz >= 90) target = 90;
    else target = 60;
  } else {
    const num = Number(requestedFps);
    if (!validTargets.includes(num)) {
      throw new Error('Emulator FPS target must be auto, 60, 90, or 120.');
    }
    target = num;
  }

  const displayCappedTarget = Math.min(target, monitorHz >= 120 ? 120 : monitorHz >= 90 ? 90 : 60);
  return {
    requestedFps: target,
    effectiveCapFps: displayCappedTarget,
    monitorHz,
    cappedByDisplay: displayCappedTarget < target,
    note: displayCappedTarget < target
      ? `Target ${target} FPS capped to ${displayCappedTarget} FPS by ${monitorHz} Hz display.`
      : 'Note: Android apps/games that lock their own render loop at 60 FPS will deliver up to 60 unique frames/sec.'
  };
}

class DisplayEngine {
  constructor(options = {}) {
    this.prefsFile = options.prefsFile || null;
    this.screen = options.screen || null;
    this.getWindow = options.getWindow || (() => null);
    this.onDisplayChanged = options.onDisplayChanged || (() => {});
    this.prefs = this._loadPrefs();
    this._attached = false;
    this._boundSync = () => this.emitSnapshot();
  }

  _loadPrefs() {
    if (!this.prefsFile || !fs.existsSync(this.prefsFile)) {
      return { preferredDisplayId: null, refreshMode: 'auto', emulatorFpsMode: 60 };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.prefsFile, 'utf8'));
      return {
        preferredDisplayId: parsed.preferredDisplayId ?? null,
        refreshMode: parsed.refreshMode ?? 'auto',
        emulatorFpsMode: parsed.emulatorFpsMode ?? 60
      };
    } catch {
      return { preferredDisplayId: null, refreshMode: 'auto', emulatorFpsMode: 60 };
    }
  }

  _savePrefs() {
    if (!this.prefsFile) return;
    fs.mkdirSync(path.dirname(this.prefsFile), { recursive: true });
    fs.writeFileSync(this.prefsFile, JSON.stringify(this.prefs, null, 2));
  }

  getInfo() {
    let rawDisplays = [];
    let primaryId = null;
    let activeId = this.prefs.preferredDisplayId;

    if (this.screen) {
      rawDisplays = this.screen.getAllDisplays();
      const primary = this.screen.getPrimaryDisplay();
      primaryId = primary?.id ?? null;

      const win = this.getWindow?.();
      if (win && !win.isDestroyed()) {
        const matched = this.screen.getDisplayMatching(win.getBounds());
        if (matched?.id !== undefined) {
          activeId = matched.id;
        }
      }
    }

    const snap = buildDisplaySnapshot(rawDisplays, primaryId, activeId);
    let refreshConfig;
    try {
      refreshConfig = resolveRefreshTarget(this.prefs.refreshMode, snap.activeDisplay);
    } catch {
      this.prefs.refreshMode = 'auto';
      refreshConfig = resolveRefreshTarget('auto', snap.activeDisplay);
    }

    return {
      ...snap,
      preferredDisplayId: this.prefs.preferredDisplayId,
      refreshMode: this.prefs.refreshMode,
      refreshConfig,
      emulatorFpsMode: this.prefs.emulatorFpsMode
    };
  }

  setPreferences(patch = {}) {
    const info = this.getInfo();
    if (patch.preferredDisplayId !== undefined) {
      if (patch.preferredDisplayId === null) {
        this.prefs.preferredDisplayId = null;
      } else {
        const match = info.displays.find(d => String(d.id) === String(patch.preferredDisplayId));
        if (!match) {
          throw new Error(`Display ${patch.preferredDisplayId} is not currently connected.`);
        }
        this.prefs.preferredDisplayId = match.id;
      }
    }
    if (patch.refreshMode !== undefined) {
      const targetDisplay = info.displays.find(d => d.id === this.prefs.preferredDisplayId) || info.activeDisplay;
      resolveRefreshTarget(patch.refreshMode, targetDisplay);
      this.prefs.refreshMode = patch.refreshMode === 'auto' ? 'auto' : Number(patch.refreshMode);
    }
    if (patch.emulatorFpsMode !== undefined) {
      resolveEmulatorFpsTarget(patch.emulatorFpsMode, info.activeDisplay.refreshHz);
      this.prefs.emulatorFpsMode = patch.emulatorFpsMode === 'auto' ? 'auto' : Number(patch.emulatorFpsMode);
    }
    this._savePrefs();
    return this.getInfo();
  }

  attachListeners() {
    if (this._attached || !this.screen) return;
    this._attached = true;
    this.screen.on('display-added', this._boundSync);
    this.screen.on('display-removed', this._boundSync);
    this.screen.on('display-metrics-changed', this._boundSync);
  }

  attachWindow(win) {
    if (!win) return;
    win.on('moved', this._boundSync);
    win.on('resize', this._boundSync);
  }

  emitSnapshot() {
    const snapshot = this.getInfo();
    this.onDisplayChanged(snapshot);
    return snapshot;
  }

  dispose() {
    if (this._attached && this.screen) {
      this.screen.removeListener('display-added', this._boundSync);
      this.screen.removeListener('display-removed', this._boundSync);
      this.screen.removeListener('display-metrics-changed', this._boundSync);
      this._attached = false;
    }
  }
}

module.exports = {
  DisplayEngine,
  SUPPORTED_REFRESH_TARGETS,
  PREFERRED_REFRESH_HZ,
  MAX_REFRESH_HZ,
  buildDisplaySnapshot,
  resolveRefreshTarget,
  resolveEmulatorFpsTarget
};
