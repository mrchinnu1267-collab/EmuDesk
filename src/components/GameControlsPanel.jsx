import React, { useState } from 'react';
import {
  Copy, Crosshair, Download, Edit3, Gamepad2, Maximize2, Minimize2, MousePointerClick,
  Move, Play, Plus, Repeat, RotateCcw, Route, Save, Trash2, Upload, Zap
} from 'lucide-react';
import { clamp01, CONTROL_META, formatKeyCode, mouseButtonToCode } from '../keymap/presets.js';

function KeyCaptureButton({ value, onChange, label }) {
  const [capturing, setCapturing] = useState(false);

  const handleKeyDown = event => {
    if (!capturing) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.code === 'Escape') {
      setCapturing(false);
      return;
    }
    onChange(event.code);
    setCapturing(false);
  };

  const handleMouseDown = event => {
    if (!capturing) return;
    event.preventDefault();
    event.stopPropagation();
    onChange(mouseButtonToCode(event.button));
    setCapturing(false);
  };

  return (
    <div className="km-field">
      <label>{label}</label>
      <button
        type="button"
        className={`km-keycap-btn ${capturing ? 'capturing' : ''}`}
        onClick={() => setCapturing(prev => !prev)}
        onKeyDown={handleKeyDown}
        onMouseDown={handleMouseDown}
        onBlur={() => setCapturing(false)}
      >
        {capturing ? 'Press key or mouse…' : formatKeyCode(value)}
      </button>
    </div>
  );
}

const PALETTE_ITEMS = [
  { type: 'tap', label: 'Single Tap', icon: MousePointerClick },
  { type: 'crazyTap', label: 'Rapid Tap', icon: Zap },
  { type: 'joystick', label: 'Joystick (WASD)', icon: Move },
  { type: 'aim', label: 'FPS Mouse Aim', icon: Crosshair },
  { type: 'swipe', label: 'Swipe Gesture', icon: Route },
  { type: 'macro', label: 'Macro Sequence', icon: Repeat }
];

export default function GameControlsPanel({
  profiles,
  activeProfile,
  mode,
  setMode,
  overlayOpacity,
  setOverlayOpacity,
  hudScale = 1,
  setHudScale,
  legacyFallback,
  setLegacyFallback,
  selectedControlId,
  setSelectedControlId,
  placementType,
  setPlacementType,
  aimLocked,
  apps,
  onSelectProfile,
  onSaveProfile,
  onCreateProfile,
  onDuplicateProfile,
  onDeleteProfile,
  onResetDefaults,
  onImportProfile,
  onExportProfile,
  onUpdateProfile,
  onAddControl,
  onUpdateControl,
  onDeleteControl,
  onJumpToMirror,
  largeMirror = false,
  onToggleLargeMirror,
  embedded = false
}) {
  const selectedControl = (activeProfile?.controls || []).find(c => c.id === selectedControlId) || null;

  const updateCrosshair = patch => {
    if (!activeProfile) return;
    onUpdateProfile({
      ...activeProfile,
      crosshair: { ...(activeProfile.crosshair || {}), ...patch }
    });
  };

  const addMacroStep = action => {
    if (!selectedControl || selectedControl.type !== 'macro') return;
    const nextStep =
      action === 'sleep'
        ? { action: 'sleep', ms: 120 }
        : action === 'swipe'
          ? { action: 'swipe', x: 0.5, y: 0.5, endX: 0.65, endY: 0.5, duration: 200 }
          : { action: 'tap', x: selectedControl.x, y: selectedControl.y };
    onUpdateControl(selectedControl.id, {
      steps: [...(selectedControl.steps || []), nextStep]
    });
  };

  const updateMacroStep = (idx, patch) => {
    if (!selectedControl || selectedControl.type !== 'macro') return;
    const nextSteps = (selectedControl.steps || []).map((step, i) =>
      i === idx ? { ...step, ...patch } : step
    );
    onUpdateControl(selectedControl.id, { steps: nextSteps });
  };

  const removeMacroStep = idx => {
    if (!selectedControl || selectedControl.type !== 'macro') return;
    const nextSteps = (selectedControl.steps || []).filter((_, i) => i !== idx);
    onUpdateControl(selectedControl.id, {
      steps: nextSteps.length ? nextSteps : [{ action: 'tap', x: selectedControl.x, y: selectedControl.y }]
    });
  };

  const card = (
    <div className={`km-card ${embedded ? 'km-card-embedded' : ''}`}>
        {/* Profile toolbar */}
        <div className="km-toolbar">
          <div className="km-toolbar-group">
            <label>Profile</label>
            <select
              className="mirror-select"
              value={activeProfile?.id || ''}
              onChange={event => onSelectProfile(event.target.value)}
            >
              {(profiles || []).map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.controls?.length || 0})
                </option>
              ))}
            </select>
          </div>

          {activeProfile && (
            <>
              <input
                className="km-input"
                value={activeProfile.name}
                onChange={event => onUpdateProfile({ ...activeProfile, name: event.target.value })}
                placeholder="Profile name"
                style={{ width: 190 }}
              />
              <input
                className="km-input"
                list="km-installed-packages"
                value={activeProfile.packageName || ''}
                onChange={event => onUpdateProfile({ ...activeProfile, packageName: event.target.value })}
                placeholder="Optional package (e.g. com.game.id)"
                style={{ width: 210 }}
              />
              <datalist id="km-installed-packages">
                {(apps || []).map(a => (
                  <option key={a.packageName} value={a.packageName}>{a.name}</option>
                ))}
              </datalist>
            </>
          )}

          <div className="km-toolbar-actions">
            <button type="button" className="primary-btn" onClick={() => activeProfile && onSaveProfile(activeProfile)}>
              <Save size={14} />
              Save
            </button>
            <button type="button" className="secondary-btn" onClick={onCreateProfile} title="New blank profile">
              <Plus size={14} />
              New
            </button>
            <button type="button" className="secondary-btn" onClick={onDuplicateProfile} title="Duplicate current profile">
              <Copy size={14} />
            </button>
            <button type="button" className="secondary-btn" onClick={onImportProfile} title="Import keymap JSON">
              <Upload size={14} />
            </button>
            <button type="button" className="secondary-btn" onClick={() => activeProfile && onExportProfile(activeProfile)} title="Export keymap JSON">
              <Download size={14} />
            </button>
            <button type="button" className="secondary-btn" onClick={onDeleteProfile} title="Delete profile">
              <Trash2 size={14} />
            </button>
            <button type="button" className="secondary-btn" onClick={onResetDefaults} title="Reset to built-in presets">
              <RotateCcw size={14} />
            </button>
          </div>
        </div>

        {/* Workspace grid: Left palette + list, Right inspector + crosshair */}
        <div className="km-grid">
          <div className="km-pane">
            <div className="km-pane-title">Add control (click to drop or click-to-place on mirror)</div>
            <div className="km-palette">
              {PALETTE_ITEMS.map(item => {
                const Icon = item.icon;
                const placing = placementType === item.type;
                return (
                  <div className="km-palette-item" key={item.type}>
                    <button
                      type="button"
                      className={`km-palette-btn ${placing ? 'placing' : ''}`}
                      onClick={() => {
                        setMode('edit');
                        setPlacementType(placing ? '' : item.type);
                      }}
                      title="Click then click anywhere on the mirrored Android screen"
                    >
                      <Icon size={14} />
                      <span>{placing ? `Click mirror: ${item.label}` : item.label}</span>
                    </button>
                    <button
                      type="button"
                      className="km-quick-add"
                      onClick={() => {
                        setMode('edit');
                        setPlacementType('');
                        onAddControl(item.type, 0.5, 0.5);
                      }}
                      title={`Add ${item.label} at center`}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="km-pane-title" style={{ marginTop: 14 }}>
              Mapped controls ({activeProfile?.controls?.length || 0})
            </div>
            <div className="km-control-list">
              {(activeProfile?.controls || []).length ? (
                activeProfile.controls.map(ctrl => {
                  const meta = CONTROL_META[ctrl.type] || CONTROL_META.tap;
                  const keyBadge =
                    ctrl.type === 'joystick'
                      ? `${formatKeyCode(ctrl.upKey)}${formatKeyCode(ctrl.leftKey)}${formatKeyCode(ctrl.downKey)}${formatKeyCode(ctrl.rightKey)}`
                      : ctrl.type === 'aim'
                        ? `${formatKeyCode(ctrl.toggleKey)} / ${formatKeyCode(ctrl.fireKey)}`
                        : formatKeyCode(ctrl.key);
                  return (
                    <div
                      key={ctrl.id}
                      className={`km-control-row ${selectedControlId === ctrl.id ? 'selected' : ''}`}
                      onClick={() => setSelectedControlId(ctrl.id)}
                    >
                      <span className="km-type-tag" style={{ background: meta.color }}>{meta.short}</span>
                      <strong>{ctrl.label}</strong>
                      <span className="km-row-key">{keyBadge}</span>
                      <button
                        type="button"
                        className="km-row-del"
                        onClick={event => {
                          event.stopPropagation();
                          onDeleteControl(ctrl.id);
                        }}
                        title="Remove control"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="km-empty">No controls in this profile yet. Add one above.</div>
              )}
            </div>
          </div>

          <div className="km-pane">
            <div className="km-pane-title">Selected control inspector</div>
            {selectedControl ? (
              <div className="km-inspector">
                <div className="km-field-row">
                  <div className="km-field" style={{ flex: 1 }}>
                    <label>Label</label>
                    <input
                      className="km-input"
                      value={selectedControl.label}
                      onChange={event => onUpdateControl(selectedControl.id, { label: event.target.value })}
                    />
                  </div>
                  <div className="km-field">
                    <label>X (0–1)</label>
                    <input
                      className="km-input"
                      type="number"
                      step="0.01"
                      min="0"
                      max="1"
                      style={{ width: 78 }}
                      value={selectedControl.x}
                      onChange={event => onUpdateControl(selectedControl.id, { x: clamp01(Number(event.target.value) || 0) })}
                    />
                  </div>
                  <div className="km-field">
                    <label>Y (0–1)</label>
                    <input
                      className="km-input"
                      type="number"
                      step="0.01"
                      min="0"
                      max="1"
                      style={{ width: 78 }}
                      value={selectedControl.y}
                      onChange={event => onUpdateControl(selectedControl.id, { y: clamp01(Number(event.target.value) || 0) })}
                    />
                  </div>
                </div>

                {(selectedControl.type === 'tap' ||
                  selectedControl.type === 'crazyTap' ||
                  selectedControl.type === 'swipe' ||
                  selectedControl.type === 'macro') && (
                  <div className="km-field-row">
                    <KeyCaptureButton
                      label="Trigger key / mouse"
                      value={selectedControl.key}
                      onChange={code => onUpdateControl(selectedControl.id, { key: code })}
                    />
                    {selectedControl.type === 'tap' && (
                      <div className="km-field">
                        <label>Press behavior</label>
                        <select
                          className="km-input"
                          value={selectedControl.holdMode || 'hold'}
                          onChange={event => onUpdateControl(selectedControl.id, { holdMode: event.target.value })}
                        >
                          <option value="hold">Hold while pressed</option>
                          <option value="instant">Instant single tap</option>
                        </select>
                      </div>
                    )}
                    {selectedControl.type === 'crazyTap' && (
                      <div className="km-field">
                        <label>Taps / sec ({selectedControl.cps || 10})</label>
                        <input
                          type="range"
                          min="1"
                          max="30"
                          value={selectedControl.cps || 10}
                          onChange={event => onUpdateControl(selectedControl.id, { cps: Number(event.target.value) })}
                        />
                      </div>
                    )}
                    {selectedControl.type === 'swipe' && (
                      <div className="km-field">
                        <label>Duration (ms)</label>
                        <input
                          className="km-input"
                          type="number"
                          min="40"
                          max="3000"
                          step="20"
                          style={{ width: 90 }}
                          value={selectedControl.duration || 220}
                          onChange={event => onUpdateControl(selectedControl.id, { duration: Number(event.target.value) || 220 })}
                        />
                      </div>
                    )}
                  </div>
                )}

                {selectedControl.type === 'joystick' && (
                  <>
                    <div className="km-field-row">
                      <KeyCaptureButton label="Up" value={selectedControl.upKey} onChange={code => onUpdateControl(selectedControl.id, { upKey: code })} />
                      <KeyCaptureButton label="Down" value={selectedControl.downKey} onChange={code => onUpdateControl(selectedControl.id, { downKey: code })} />
                      <KeyCaptureButton label="Left" value={selectedControl.leftKey} onChange={code => onUpdateControl(selectedControl.id, { leftKey: code })} />
                      <KeyCaptureButton label="Right" value={selectedControl.rightKey} onChange={code => onUpdateControl(selectedControl.id, { rightKey: code })} />
                    </div>
                    <div className="km-field-row">
                      <div className="km-field" style={{ flex: 1 }}>
                        <label>Joystick radius ({Math.round((selectedControl.radius || 0.11) * 100)}%)</label>
                        <input
                          type="range"
                          min="0.04"
                          max="0.35"
                          step="0.01"
                          value={selectedControl.radius || 0.11}
                          onChange={event => onUpdateControl(selectedControl.id, { radius: Number(event.target.value) })}
                        />
                      </div>
                      <div className="km-field">
                        <label>Smooth steps</label>
                        <input
                          className="km-input"
                          type="number"
                          min="1"
                          max="10"
                          style={{ width: 74 }}
                          value={selectedControl.steps || 4}
                          onChange={event => onUpdateControl(selectedControl.id, { steps: Number(event.target.value) || 4 })}
                        />
                      </div>
                    </div>
                  </>
                )}

                {selectedControl.type === 'aim' && (
                  <>
                    <div className="km-field-row">
                      <KeyCaptureButton label="Lock / unlock aim" value={selectedControl.toggleKey} onChange={code => onUpdateControl(selectedControl.id, { toggleKey: code })} />
                      <KeyCaptureButton label="Fire (locked)" value={selectedControl.fireKey} onChange={code => onUpdateControl(selectedControl.id, { fireKey: code })} />
                      <KeyCaptureButton label="Scope / ADS" value={selectedControl.scopeKey || 'MouseRight'} onChange={code => onUpdateControl(selectedControl.id, { scopeKey: code })} />
                      <KeyCaptureButton label="Free look (hold)" value={selectedControl.freeLookKey || 'AltLeft'} onChange={code => onUpdateControl(selectedControl.id, { freeLookKey: code })} />
                      <div className="km-field">
                        <label>Status</label>
                        <span className={`pill ${aimLocked ? 'good' : 'muted'}`}>
                          {aimLocked ? 'Mouse locked' : 'Unlocked'}
                        </span>
                      </div>
                    </div>
                    <div className="km-field-row">
                      <div className="km-field">
                        <label>Fire mode</label>
                        <select
                          className="km-input"
                          value={selectedControl.fireHoldMode || 'hold'}
                          onChange={event => onUpdateControl(selectedControl.id, { fireHoldMode: event.target.value })}
                        >
                          <option value="hold">Hold while pressed</option>
                          <option value="instant">Single tap</option>
                        </select>
                      </div>
                      <div className="km-field">
                        <label>Scope mode</label>
                        <select
                          className="km-input"
                          value={selectedControl.scopeHoldMode || 'hold'}
                          onChange={event => onUpdateControl(selectedControl.id, { scopeHoldMode: event.target.value })}
                        >
                          <option value="hold">Hold while pressed</option>
                          <option value="instant">Toggle / tap</option>
                        </select>
                      </div>
                    </div>
                    <div className="km-field-row">
                      <div className="km-field" style={{ flex: 1 }}>
                        <label>Sens X ({selectedControl.sensitivityX})</label>
                        <input
                          type="range"
                          min="0.2"
                          max="5"
                          step="0.1"
                          value={selectedControl.sensitivityX || 1.2}
                          onChange={event => onUpdateControl(selectedControl.id, { sensitivityX: Number(event.target.value) })}
                        />
                      </div>
                      <div className="km-field" style={{ flex: 1 }}>
                        <label>Sens Y ({selectedControl.sensitivityY})</label>
                        <input
                          type="range"
                          min="0.2"
                          max="5"
                          step="0.1"
                          value={selectedControl.sensitivityY || 1.0}
                          onChange={event => onUpdateControl(selectedControl.id, { sensitivityY: Number(event.target.value) })}
                        />
                      </div>
                    </div>
                    <div className="km-field-row">
                      <label className="km-check">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedControl.invertY)}
                          onChange={event => onUpdateControl(selectedControl.id, { invertY: event.target.checked })}
                        />
                        Invert Y axis
                      </label>
                      <label className="km-check">
                        <input
                          type="checkbox"
                          checked={selectedControl.autoRecenter !== false}
                          onChange={event => onUpdateControl(selectedControl.id, { autoRecenter: event.target.checked })}
                        />
                        Auto-recenter look touch at boundary
                      </label>
                    </div>
                  </>
                )}

                {selectedControl.type === 'macro' && (
                  <div className="km-macro-box">
                    <div className="km-macro-header">
                      <span>Macro steps ({selectedControl.steps?.length || 0})</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="secondary-btn" style={{ height: 27, padding: '0 8px' }} onClick={() => addMacroStep('tap')}>+ Tap</button>
                        <button type="button" className="secondary-btn" style={{ height: 27, padding: '0 8px' }} onClick={() => addMacroStep('swipe')}>+ Swipe</button>
                        <button type="button" className="secondary-btn" style={{ height: 27, padding: '0 8px' }} onClick={() => addMacroStep('sleep')}>+ Wait</button>
                      </div>
                    </div>
                    {(selectedControl.steps || []).map((step, idx) => (
                      <div className="km-macro-step" key={idx}>
                        <span className="km-step-idx">{idx + 1}. {step.action.toUpperCase()}</span>
                        {step.action === 'sleep' ? (
                          <input
                            className="km-input"
                            type="number"
                            min="20"
                            max="5000"
                            step="20"
                            value={step.ms}
                            onChange={event => updateMacroStep(idx, { ms: Number(event.target.value) || 100 })}
                            style={{ width: 90 }}
                          />
                        ) : (
                          <>
                            <input
                              className="km-input"
                              type="number"
                              step="0.01"
                              min="0"
                              max="1"
                              value={step.x}
                              onChange={event => updateMacroStep(idx, { x: clamp01(Number(event.target.value) || 0) })}
                              style={{ width: 68 }}
                            />
                            <input
                              className="km-input"
                              type="number"
                              step="0.01"
                              min="0"
                              max="1"
                              value={step.y}
                              onChange={event => updateMacroStep(idx, { y: clamp01(Number(event.target.value) || 0) })}
                              style={{ width: 68 }}
                            />
                          </>
                        )}
                        <button type="button" className="km-row-del" onClick={() => removeMacroStep(idx)}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="km-empty">Select a control from the list or click one on the mirrored screen in Edit layout mode.</div>
            )}

            {/* Crosshair + Runtime settings */}
            <div className="km-pane-title" style={{ marginTop: 16 }}>Crosshair &amp; injection settings</div>
            <div className="km-field-row" style={{ alignItems: 'center' }}>
              <label className="km-check">
                <input
                  type="checkbox"
                  checked={Boolean(activeProfile?.crosshair?.enabled)}
                  onChange={event => updateCrosshair({ enabled: event.target.checked })}
                />
                Show center crosshair
              </label>
              <select
                className="km-input"
                value={activeProfile?.crosshair?.style || 'cross'}
                onChange={event => updateCrosshair({ style: event.target.value })}
              >
                <option value="cross">Cross</option>
                <option value="dot">Dot</option>
                <option value="circle">Circle</option>
              </select>
              <input
                type="color"
                value={activeProfile?.crosshair?.color || '#22c55e'}
                onChange={event => updateCrosshair({ color: event.target.value })}
                title="Crosshair color"
              />
              <div className="km-field">
                <label>Size ({activeProfile?.crosshair?.size || 20}px)</label>
                <input
                  type="range"
                  min="8"
                  max="48"
                  value={activeProfile?.crosshair?.size || 20}
                  onChange={event => updateCrosshair({ size: Number(event.target.value) })}
                />
              </div>
            </div>

            <div className="km-field-row" style={{ marginTop: 10 }}>
              <div className="km-field">
                <label>HUD opacity ({Math.round(overlayOpacity * 100)}%)</label>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={overlayOpacity}
                  onChange={event => setOverlayOpacity(Number(event.target.value))}
                />
              </div>
              {setHudScale && (
                <div className="km-field">
                  <label>HUD size ({Math.round(hudScale * 100)}%)</label>
                  <input
                    type="range"
                    min="0.6"
                    max="1.5"
                    step="0.05"
                    value={hudScale}
                    onChange={event => setHudScale(Number(event.target.value))}
                  />
                </div>
              )}
              <label className="km-check">
                <input
                  type="checkbox"
                  checked={legacyFallback}
                  onChange={event => setLegacyFallback(event.target.checked)}
                />
                Legacy ADB tap/swipe fallback (Android &lt; 10)
              </label>
            </div>
          </div>
        </div>
      </div>
  );

  if (embedded) return card;

  return (
    <section className="section" id="game-controls">
      <div className="section-heading">
        <div>
          <h2>Game controls &amp; keymapping</h2>
          <p>
            Configure keyboard, WASD joystick, FPS mouse aim, rapid-tap, swipe, and macro overlays on the mirrored Android screen
          </p>
        </div>

        <div className="heading-actions">
          <div className="km-mode-tabs" role="group" aria-label="Keymap mode">
            <button
              type="button"
              className={`km-mode-btn ${mode === 'off' ? 'active' : ''}`}
              onClick={() => { setPlacementType(''); setMode('off'); }}
            >
              Off
            </button>
            <button
              type="button"
              className={`km-mode-btn ${mode === 'edit' ? 'active' : ''}`}
              onClick={() => setMode('edit')}
            >
              <Edit3 size={13} />
              Edit layout
            </button>
            <button
              type="button"
              className={`km-mode-btn play ${mode === 'play' ? 'active' : ''}`}
              onClick={() => { setPlacementType(''); setMode('play'); }}
            >
              <Play size={13} />
              Play active
            </button>
          </div>

          {onToggleLargeMirror && (
            <button
              type="button"
              className={`secondary-btn ${largeMirror ? 'primary' : ''}`}
              onClick={onToggleLargeMirror}
              title="Open game mirroring in full-viewport Large Screen mode"
            >
              {largeMirror ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              {largeMirror ? 'Exit large' : 'Large screen'}
            </button>
          )}

          <button type="button" className="secondary-btn" onClick={onJumpToMirror}>
            <Gamepad2 size={15} />
            Go to mirror
          </button>
        </div>
      </div>

      {card}
    </section>
  );
}
