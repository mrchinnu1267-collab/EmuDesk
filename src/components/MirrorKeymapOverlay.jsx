import React, { useRef } from 'react';
import { Compass, Crosshair, Eye, Flame, Focus, Move, MousePointerClick, Repeat, Route, Target, Zap } from 'lucide-react';
import { clamp01, CONTROL_META, formatKeyCode } from '../keymap/presets.js';

function ControlBadge({ control, selected, active, activeIds, editMode, onPointerDown }) {
  const meta = CONTROL_META[control.type] || CONTROL_META.tap;

  if (control.type === 'joystick') {
    const diameterPct = `${Math.round((control.radius || 0.11) * 200)}%`;
    return (
      <div
        className={`km-node km-joystick ${selected ? 'selected' : ''} ${active ? 'active' : ''}`}
        style={{
          left: `${control.x * 100}%`,
          top: `${control.y * 100}%`,
          width: diameterPct,
          aspectRatio: '1 / 1',
          pointerEvents: editMode ? 'auto' : 'none'
        }}
        onPointerDown={event => onPointerDown(event, control.id, 'main')}
        title={control.label}
      >
        <span className="km-joy-dir km-joy-up">{formatKeyCode(control.upKey)}</span>
        <span className="km-joy-dir km-joy-down">{formatKeyCode(control.downKey)}</span>
        <span className="km-joy-dir km-joy-left">{formatKeyCode(control.leftKey)}</span>
        <span className="km-joy-dir km-joy-right">{formatKeyCode(control.rightKey)}</span>
        <span className="km-joy-center">
          <Move size={13} />
        </span>
      </div>
    );
  }

  if (control.type === 'dpad') {
    const diameterPct = `${Math.round((control.radius || 0.11) * 200)}%`;
    return (
      <div
        className={`km-node km-joystick ${selected ? 'selected' : ''} ${active ? 'active' : ''}`}
        style={{
          left: `${control.x * 100}%`,
          top: `${control.y * 100}%`,
          width: diameterPct,
          aspectRatio: '1 / 1',
          borderColor: selected ? '#2563eb' : '#0ea5e9',
          background: active ? 'rgba(14, 165, 233, 0.22)' : 'rgba(14, 165, 233, 0.1)',
          pointerEvents: editMode ? 'auto' : 'none'
        }}
        onPointerDown={event => onPointerDown(event, control.id, 'main')}
        title={`${control.label} (${control.diagonal === false ? '4-Way' : '8-Way'})`}
      >
        <span className="km-joy-dir km-joy-up">{formatKeyCode(control.upKey)}</span>
        <span className="km-joy-dir km-joy-down">{formatKeyCode(control.downKey)}</span>
        <span className="km-joy-dir km-joy-left">{formatKeyCode(control.leftKey)}</span>
        <span className="km-joy-dir km-joy-right">{formatKeyCode(control.rightKey)}</span>
        <span className="km-joy-center" title={control.diagonal === false ? '4-way' : '8-way'}>
          <Compass size={13} />
        </span>
      </div>
    );
  }

  if (control.type === 'skill') {
    const diameterPct = `${Math.round((control.radius || 0.14) * 200)}%`;
    return (
      <div
        className={`km-node km-joystick ${selected ? 'selected' : ''} ${active ? 'active' : ''}`}
        style={{
          left: `${control.x * 100}%`,
          top: `${control.y * 100}%`,
          width: diameterPct,
          aspectRatio: '1 / 1',
          borderStyle: 'dashed',
          borderColor: selected ? '#2563eb' : '#ec4899',
          background: active ? 'rgba(236, 72, 153, 0.24)' : 'rgba(236, 72, 153, 0.1)',
          pointerEvents: editMode ? 'auto' : 'none'
        }}
        onPointerDown={event => onPointerDown(event, control.id, 'main')}
        title={`${control.label} (${formatKeyCode(control.key)} · ${control.activationMode === 'quick' ? 'Quick' : 'Hold-Aim'})`}
      >
        <span
          className="km-joy-center"
          style={{
            minWidth: 42,
            height: 24,
            padding: '0 6px',
            borderRadius: 999,
            background: '#ec4899',
            color: '#fff',
            fontSize: 11,
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4
          }}
        >
          <Target size={11} />
          {formatKeyCode(control.key)}
        </span>
      </div>
    );
  }

  if (control.type === 'aim') {
    return (
      <>
        <div
          className={`km-node km-aim ${selected ? 'selected' : ''} ${active ? 'active' : ''}`}
          style={{
            left: `${control.x * 100}%`,
            top: `${control.y * 100}%`,
            pointerEvents: editMode ? 'auto' : 'none'
          }}
          onPointerDown={event => onPointerDown(event, control.id, 'main')}
          title={`${control.label} (${formatKeyCode(control.toggleKey)})`}
        >
          <Crosshair size={14} />
          <span>{formatKeyCode(control.toggleKey)}</span>
        </div>

        <div
          className={`km-node km-fire ${selected ? 'selected' : ''} ${activeIds?.has(`${control.id}:fire`) ? 'active' : ''}`}
          style={{
            left: `${control.fireX * 100}%`,
            top: `${control.fireY * 100}%`,
            pointerEvents: editMode ? 'auto' : 'none'
          }}
          onPointerDown={event => onPointerDown(event, control.id, 'fire')}
          title={`Fire (${formatKeyCode(control.fireKey)})`}
        >
          <Flame size={13} />
          <span>{formatKeyCode(control.fireKey)}</span>
        </div>

        <div
          className={`km-node km-scope ${selected ? 'selected' : ''} ${activeIds?.has(`${control.id}:scope`) ? 'active' : ''}`}
          style={{
            left: `${(control.scopeX ?? 0.94) * 100}%`,
            top: `${(control.scopeY ?? 0.49) * 100}%`,
            pointerEvents: editMode ? 'auto' : 'none'
          }}
          onPointerDown={event => onPointerDown(event, control.id, 'scope')}
          title={`Scope / ADS (${formatKeyCode(control.scopeKey || 'MouseRight')})`}
        >
          <Focus size={13} />
          <span>{formatKeyCode(control.scopeKey || 'MouseRight')}</span>
        </div>

        <div
          className={`km-node km-freelook ${selected ? 'selected' : ''} ${activeIds?.has(`${control.id}:freelook`) ? 'active' : ''}`}
          style={{
            left: `${(control.freeLookX ?? 0.69) * 100}%`,
            top: `${(control.freeLookY ?? 0.43) * 100}%`,
            pointerEvents: editMode ? 'auto' : 'none'
          }}
          onPointerDown={event => onPointerDown(event, control.id, 'freelook')}
          title={`Free Look (${formatKeyCode(control.freeLookKey || 'AltLeft')})`}
        >
          <Eye size={13} />
          <span>{formatKeyCode(control.freeLookKey || 'AltLeft')}</span>
        </div>
      </>
    );
  }

  const icon =
    control.type === 'crazyTap' ? <Zap size={12} /> :
    control.type === 'swipe' ? <Route size={12} /> :
    control.type === 'macro' ? <Repeat size={12} /> :
    <MousePointerClick size={12} />;

  return (
    <>
      <div
        className={`km-node ${selected ? 'selected' : ''} ${active ? 'active' : ''}`}
        style={{
          left: `${control.x * 100}%`,
          top: `${control.y * 100}%`,
          borderColor: selected ? '#2563eb' : meta.color,
          pointerEvents: editMode ? 'auto' : 'none'
        }}
        onPointerDown={event => onPointerDown(event, control.id, 'main')}
        title={`${control.label} (${formatKeyCode(control.key)})`}
      >
        {icon}
        <span>{formatKeyCode(control.key)}</span>
      </div>

      {control.type === 'swipe' && (
        <div
          className={`km-node km-swipe-end ${selected ? 'selected' : ''}`}
          style={{
            left: `${control.endX * 100}%`,
            top: `${control.endY * 100}%`,
            pointerEvents: editMode ? 'auto' : 'none'
          }}
          onPointerDown={event => onPointerDown(event, control.id, 'swipeEnd')}
          title="Swipe end point"
        >
          END
        </div>
      )}
    </>
  );
}

export default function MirrorKeymapOverlay({
  profile,
  mode,
  opacity,
  hudScale = 1,
  selectedControlId,
  activeIds,
  placementType,
  onSelectControl,
  onMoveControl,
  onPlaceControl
}) {
  const overlayRef = useRef(null);
  const dragRef = useRef(null);

  if (!profile) return null;
  const editMode = mode === 'edit';
  const showNodes = mode === 'edit' || mode === 'play';

  const toNormalized = (clientX, clientY) => {
    const box = overlayRef.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return null;
    return {
      x: clamp01((clientX - box.left) / box.width),
      y: clamp01((clientY - box.top) / box.height)
    };
  };

  const handleBackgroundPointerDown = event => {
    if (!editMode || event.button !== 0) return;
    if (placementType) {
      event.preventDefault();
      event.stopPropagation();
      const pt = toNormalized(event.clientX, event.clientY);
      if (pt) onPlaceControl(placementType, pt.x, pt.y);
    }
  };

  const handleNodePointerDown = (event, controlId, handleKind) => {
    if (!editMode || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    onSelectControl(controlId);
    dragRef.current = { controlId, handleKind };
    overlayRef.current?.setPointerCapture?.(event.pointerId);
  };

  const handleOverlayPointerMove = event => {
    if (!dragRef.current || !editMode) return;
    const pt = toNormalized(event.clientX, event.clientY);
    if (!pt) return;
    onMoveControl(dragRef.current.controlId, dragRef.current.handleKind, pt.x, pt.y);
  };

  const handleOverlayPointerUp = event => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      overlayRef.current?.releasePointerCapture?.(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  const crosshair = profile.crosshair;
  const controls = profile.controls || [];
  const swipeControls = controls.filter(c => c.type === 'swipe');
  const aimControls = controls.filter(c => c.type === 'aim');

  return (
    <div
      ref={overlayRef}
      className={`km-overlay ${editMode ? 'is-editing' : ''} ${placementType ? 'is-placing' : ''}`}
      style={{
        '--hud-scale': String(hudScale),
        pointerEvents: editMode ? 'auto' : 'none',
        opacity: showNodes ? opacity : 1
      }}
      onPointerDown={handleBackgroundPointerDown}
      onPointerMove={handleOverlayPointerMove}
      onPointerUp={handleOverlayPointerUp}
      onPointerCancel={handleOverlayPointerUp}
    >
      {crosshair?.enabled && (
        <div
          className="km-crosshair"
          style={{
            color: crosshair.color || '#22c55e',
            width: crosshair.size || 20,
            height: crosshair.size || 20
          }}
        >
          {crosshair.style === 'dot' && (
            <span
              className="km-crosshair-dot"
              style={{ background: crosshair.color || '#22c55e' }}
            />
          )}
          {crosshair.style === 'circle' && (
            <span
              className="km-crosshair-circle"
              style={{ borderColor: crosshair.color || '#22c55e' }}
            />
          )}
          {crosshair.style === 'cross' && (
            <svg viewBox="0 0 24 24" width="100%" height="100%">
              <line x1="12" y1="2" x2="12" y2="9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <line x1="12" y1="15" x2="12" y2="22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <line x1="2" y1="12" x2="9" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <line x1="15" y1="12" x2="22" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <circle cx="12" cy="12" r="1.5" fill="currentColor" />
            </svg>
          )}
        </div>
      )}

      {showNodes && (
        <svg className="km-lines" viewBox="0 0 1000 1000" preserveAspectRatio="none">
          <defs>
            <marker id="km-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
              <path d="M0,0 L0,6 L7,3 z" fill="#7c3aed" />
            </marker>
          </defs>
          {swipeControls.map(ctrl => (
            <line
              key={ctrl.id}
              x1={ctrl.x * 1000}
              y1={ctrl.y * 1000}
              x2={ctrl.endX * 1000}
              y2={ctrl.endY * 1000}
              stroke="#7c3aed"
              strokeWidth="4"
              strokeDasharray="10 6"
              markerEnd="url(#km-arrow)"
            />
          ))}
          {aimControls.map(ctrl => (
            <React.Fragment key={`${ctrl.id}-links`}>
              <line
                x1={ctrl.x * 1000}
                y1={ctrl.y * 1000}
                x2={ctrl.fireX * 1000}
                y2={ctrl.fireY * 1000}
                stroke="#dc2626"
                strokeWidth="2.5"
                strokeDasharray="6 6"
                opacity="0.55"
              />
              <line
                x1={ctrl.x * 1000}
                y1={ctrl.y * 1000}
                x2={(ctrl.scopeX ?? 0.94) * 1000}
                y2={(ctrl.scopeY ?? 0.49) * 1000}
                stroke="#0284c7"
                strokeWidth="2"
                strokeDasharray="6 6"
                opacity="0.55"
              />
              <line
                x1={ctrl.x * 1000}
                y1={ctrl.y * 1000}
                x2={(ctrl.freeLookX ?? 0.69) * 1000}
                y2={(ctrl.freeLookY ?? 0.43) * 1000}
                stroke="#14b8a6"
                strokeWidth="2"
                strokeDasharray="6 6"
                opacity="0.55"
              />
            </React.Fragment>
          ))}
        </svg>
      )}

      {showNodes &&
        controls.map(control => (
          <ControlBadge
            key={control.id}
            control={control}
            selected={selectedControlId === control.id}
            active={activeIds?.has(control.id)}
            activeIds={activeIds}
            editMode={editMode}
            onPointerDown={handleNodePointerDown}
          />
        ))}
    </div>
  );
}
