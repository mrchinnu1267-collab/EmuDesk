
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, AlertCircle, AppWindow, ArrowDownToLine, ChevronRight,
  CircleHelp, Cpu, Download, FolderOpen, Gamepad2, HardDrive,
  Layers3, Monitor, Play, Plus, RefreshCw, Search, Settings2,
  Smartphone, Square, Terminal, Wifi, X
} from 'lucide-react';
import './styles.css';

function App() {
  const [status, setStatus] = useState({
    ready: false,
    avds: [],
    devices: [],
    message: 'Checking Android SDK…'
  });

  const [logs, setLogs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedSerial, setSelectedSerial] = useState('');
  const [mirroring, setMirroring] = useState(false);
  const [frame, setFrame] = useState('');
  const [mirrorError, setMirrorError] = useState('');
  const [touchError, setTouchError] = useState('');
  const [keyboardError, setKeyboardError] = useState('');
  const [scrcpyBusy, setScrcpyBusy] = useState(false);
  const [scrcpySerial, setScrcpySerial] = useState('');

  const inFlight = useRef(false);
  const mirrorImageRef = useRef(null);
  const pointerStartRef = useRef(null);

  // ==========================================
  // REFRESH DEVICES
  // ==========================================

  const refresh = useCallback(async () => {
    setBusy(true);

    try {
      const result = await window.androidDesk.refresh();
      setStatus(result);

      if (!selectedSerial && result.devices?.length) {
        const available = result.devices.find(
          device => device.state === 'device'
        );

        if (available) {
          setSelectedSerial(available.serial);
        }
      }
    } catch (error) {
      setNotice(error.message || 'Unable to refresh devices.');
    } finally {
      setBusy(false);
    }
  }, [selectedSerial]);

  useEffect(() => {
    refresh();

    const unsubscribe = window.androidDesk.onLog(entry => {
      setLogs(previous => [entry, ...previous].slice(0, 30));
    });

    return unsubscribe;
  }, [refresh]);

  // ==========================================
  // LIVE SCREEN MIRRORING
  // ==========================================

  useEffect(() => {
    if (!mirroring || !selectedSerial) return;

    let active = true;

    const capture = async () => {
      if (!active || inFlight.current) return;

      inFlight.current = true;

      try {
        const result = await window.androidDesk.mirrorFrame(
          selectedSerial
        );

        if (active && result?.data) {
          setFrame(
            `data:${result.mimeType};base64,${result.data}`
          );
          setMirrorError('');
        }
      } catch (error) {
        if (active) {
          setMirrorError(
            error.message || 'Screen capture failed.'
          );
        }
      } finally {
        inFlight.current = false;
      }
    };

    capture();

    const timer = setInterval(capture, 1000);

    return () => {
      active = false;
      clearInterval(timer);
      inFlight.current = false;
    };
  }, [mirroring, selectedSerial]);

  // ==========================================
  // MOUSE COORDINATE CONVERSION
  // ==========================================

  const getAndroidCoordinates = (clientX, clientY) => {
    const image = mirrorImageRef.current;

    if (!image || !image.naturalWidth || !image.naturalHeight) {
      return null;
    }

    const rect = image.getBoundingClientRect();

    if (!rect.width || !rect.height) return null;

    const x = Math.round(
      ((clientX - rect.left) / rect.width) * image.naturalWidth
    );

    const y = Math.round(
      ((clientY - rect.top) / rect.height) * image.naturalHeight
    );

    return {
      x: Math.max(0, Math.min(image.naturalWidth - 1, x)),
      y: Math.max(0, Math.min(image.naturalHeight - 1, y))
    };
  };

  // ==========================================
  // MOUSE CLICK AND SWIPE
  // ==========================================

  const handleMirrorPointerDown = event => {
    if (!mirroring || !selectedSerial || !frame) return;
    if (event.button !== 0) return;

    event.preventDefault();

    // Give the mirrored screen keyboard focus.
    event.currentTarget.focus();

    event.currentTarget.setPointerCapture(event.pointerId);

    pointerStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      time: Date.now()
    };
  };

  const handleMirrorPointerUp = async event => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;

    if (!start || !mirroring || !selectedSerial) return;

    const from = getAndroidCoordinates(start.x, start.y);
    const to = getAndroidCoordinates(event.clientX, event.clientY);

    if (!from || !to) return;

    const distance = Math.hypot(
      event.clientX - start.x,
      event.clientY - start.y
    );

    try {
      setTouchError('');

      if (distance < 8) {
        await window.androidDesk.mirrorTap(
          selectedSerial,
          from.x,
          from.y
        );
      } else {
        const duration = Math.max(
          100,
          Math.min(10000, Date.now() - start.time)
        );

        await window.androidDesk.mirrorSwipe(
          selectedSerial,
          from.x,
          from.y,
          to.x,
          to.y,
          duration
        );
      }
    } catch (error) {
      setTouchError(
        error.message || 'Android touch input failed.'
      );
    }
  };

  const handleMirrorPointerCancel = () => {
    pointerStartRef.current = null;
  };

  // ==========================================
  // KEYBOARD CONTROL
  // ==========================================

  const handleMirrorKeyDown = async event => {
    if (!mirroring || !selectedSerial) return;

    // Do not interfere with operating-system shortcuts.
    if (event.altKey || event.metaKey) return;

    const key = event.key;

    const keyMap = {
      Enter: 'ENTER',
      Backspace: 'BACKSPACE',
      Delete: 'DELETE',
      Escape: 'ESCAPE',
      Tab: 'TAB',
      ' ': 'SPACE',
      ArrowUp: 'UP',
      ArrowDown: 'DOWN',
      ArrowLeft: 'LEFT',
      ArrowRight: 'RIGHT',
      Home: 'HOME'
    };

    try {
      setKeyboardError('');

      // Ctrl+A
      if (event.ctrlKey && key.toLowerCase() === 'a') {
        event.preventDefault();

        await window.androidDesk.mirrorKey(
          selectedSerial,
          'CTRL+A'
        );

        return;
      }

      // Supported special keys.
      if (keyMap[key]) {
        event.preventDefault();

        await window.androidDesk.mirrorKey(
          selectedSerial,
          keyMap[key]
        );

        return;
      }

      // Ignore modifier-only keys.
      if (
        key === 'Shift' ||
        key === 'Control' ||
        key === 'Alt' ||
        key === 'Meta' ||
        key === 'CapsLock'
      ) {
        return;
      }

      // Send printable characters to Android.
      if (key.length === 1 && !event.ctrlKey) {
        event.preventDefault();

        await window.androidDesk.mirrorText(
          selectedSerial,
          key
        );
      }
    } catch (error) {
      setKeyboardError(
        error.message || 'Keyboard input failed.'
      );
    }
  };

  // ==========================================
  // SCRCPY WINDOW CONTROL
  // ==========================================

  const scrcpyRunning = Boolean(scrcpySerial);

  const handleStartScrcpyFor = async serial => {
    if (!serial || scrcpyBusy) return;
    setScrcpyBusy(true);
    setNotice('');
    try {
      await window.androidDesk.startScrcpy(serial);
      setScrcpySerial(serial);
      setNotice(`scrcpy opened for ${serial}.`);
    } catch (error) {
      setNotice(error.message || 'Could not start scrcpy.');
    } finally {
      setScrcpyBusy(false);
    }
  };

  const handleStopScrcpyFor = async serial => {
    if (!serial || scrcpyBusy) return;
    setScrcpyBusy(true);
    try {
      await window.androidDesk.stopScrcpy(serial);
      if (scrcpySerial === serial) setScrcpySerial('');
      setNotice(`scrcpy stopped for ${serial}.`);
    } catch (error) {
      setNotice(error.message || 'Could not stop scrcpy.');
    } finally {
      setScrcpyBusy(false);
    }
  };

  const handleStartScrcpy = () => handleStartScrcpyFor(selectedSerial);
  const handleStopScrcpy = () => handleStopScrcpyFor(scrcpySerial);

  const openEmbeddedMirror = serial => {
    setSelectedSerial(serial);
    setFrame('');
    setMirrorError('');
    setTouchError('');
    setKeyboardError('');
    setMirroring(true);
    document.getElementById('mirroring')?.scrollIntoView({ behavior: 'smooth' });
  };

  // ==========================================
  // GENERAL DEVICE ACTION
  // ==========================================

  const action = async (fn, success) => {
    try {
      const result = await fn();

      if (success && !result?.canceled) {
        setNotice(success);
      }

      await refresh();
    } catch (error) {
      setNotice(error.message || 'Action failed.');
    }
  };

  const filteredAvds = status.avds.filter(name =>
    name.toLowerCase().includes(query.toLowerCase())
  );

  const running = status.devices.filter(
    device => device.state === 'device'
  ).length;

  const availableDevices = status.devices.filter(
    device => device.state === 'device'
  );

  const getDeviceModel = device =>
    device.details?.match(/model:([^\s]+)/)?.[1]?.replace(/_/g, ' ') || 'Android device';

  const getDeviceType = device => {
    if (device.serial.startsWith('emulator-')) return 'Emulator';
    if (device.serial.includes(':')) return 'Wi-Fi';
    return 'USB';
  };

  // ==========================================
  // UI
  // ==========================================

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Layers3 size={21} />
          </div>

          <div>
            <strong>Studio Desk</strong>
            <span>ANDROID CONTROL CENTER</span>
          </div>
        </div>

        <div className="nav-label">WORKSPACE</div>

        <button className="nav-item active">
          <AppWindow size={18} />
          Overview
          <span className="nav-dot" />
        </button>

        <button
          className="nav-item"
          onClick={() =>
            document.getElementById('devices')?.scrollIntoView({
              behavior: 'smooth'
            })
          }
        >
          <Smartphone size={18} />
          Devices
        </button>

        <button
          className="nav-item"
          onClick={() =>
            document.getElementById('instances')?.scrollIntoView({
              behavior: 'smooth'
            })
          }
        >
          <Monitor size={18} />
          Virtual devices
        </button>

        <button
          className="nav-item"
          onClick={() =>
            setNotice('Game controls are planned for a later milestone.')
          }
        >
          <Gamepad2 size={18} />
          Game controls
          <span className="soon">SOON</span>
        </button>

        <div className="nav-label tools-label">TOOLS</div>

        <button
          className="nav-item"
          onClick={() => window.androidDesk.openSdkManager()}
        >
          <FolderOpen size={18} />
          SDK location
        </button>

        <button
          className="nav-item"
          onClick={() =>
            setNotice('Performance profiles are planned for a later milestone.')
          }
        >
          <Cpu size={18} />
          Performance
        </button>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon">
              <CircleHelp size={18} />
            </div>

            <strong>Need a hand?</strong>

            <p>
              Install Android Studio and an Android Virtual Device to get started.
            </p>

            <a
              href="https://developer.android.com/studio"
              target="_blank"
              rel="noreferrer"
            >
              Android setup guide
              <ChevronRight size={13} />
            </a>
          </div>

          <div className="profile">
            <div className="avatar">AS</div>

            <div>
              <strong>Local workspace</strong>
              <span>Windows desktop</span>
            </div>

            <Settings2 size={17} />
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            Workspace <ChevronRight size={14} /> <b>Overview</b>
          </div>

          <div className="top-actions">
            <div className={`connection ${status.ready ? 'online' : ''}`}>
              <span />
              {status.ready ? 'SDK connected' : 'SDK not detected'}
            </div>

            <button
              className="icon-btn"
              title="Refresh"
              onClick={refresh}
            >
              <RefreshCw
                size={17}
                className={busy ? 'spin' : ''}
              />
            </button>

            <div className="avatar small">AS</div>
          </div>
        </header>

        <div className="content">
          <section className="welcome-row">
            <div>
              <div className="eyebrow">ANDROID ENVIRONMENT</div>

              <h1>Your device workspace.</h1>

              <p>
                Launch virtual devices, manage connected phones and install
                APKs — all from one place.
              </p>
            </div>

            <button
              className="primary-btn"
              onClick={() =>
                document.getElementById('instances')?.scrollIntoView({
                  behavior: 'smooth'
                })
              }
            >
              <Plus size={17} />
              New virtual device
            </button>
          </section>

          {notice && (
            <div className="notice">
              <AlertCircle size={16} />
              <span>{notice}</span>

              <button onClick={() => setNotice('')}>
                <X size={15} />
              </button>
            </div>
          )}

          <section className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon purple">
                <Smartphone size={19} />
              </div>

              <span>Connected devices</span>
              <strong>{running}</strong>
              <small>{status.devices.length} detected by ADB</small>
            </div>

            <div className="stat-card">
              <div className="stat-icon blue">
                <Monitor size={19} />
              </div>

              <span>Virtual devices</span>
              <strong>{status.avds.length}</strong>
              <small>Available AVD profiles</small>
            </div>

            <div className="stat-card">
              <div className="stat-icon green">
                <HardDrive size={19} />
              </div>

              <span>SDK status</span>

              <strong className="status-word">
                {status.ready ? 'Ready' : 'Setup needed'}
              </strong>

              <small>
                {status.ready
                  ? 'Android tools detected'
                  : 'SDK path not found'}
              </small>
            </div>

            <div className="stat-card">
              <div className="stat-icon orange">
                <Wifi size={19} />
              </div>

              <span>ADB connection</span>

              <strong className="status-word">
                {running ? 'Active' : 'Idle'}
              </strong>

              <small>Local device bridge</small>
            </div>
          </section>

          {!status.ready && (
            <section className="setup-banner">
              <div className="setup-symbol">
                <Download size={22} />
              </div>

              <div className="setup-copy">
                <strong>Connect your Android SDK</strong>

                <p>
                  Install Android Studio, then install Android SDK
                  Platform-Tools and Android Emulator. Set
                  <code> ANDROID_SDK_ROOT </code>
                  if your SDK is in a custom folder.
                </p>

                <a
                  href="https://developer.android.com/studio"
                  target="_blank"
                  rel="noreferrer"
                >
                  Download Android Studio
                  <ChevronRight size={14} />
                </a>
              </div>

              <button className="secondary-btn" onClick={refresh}>
                Check again
              </button>
            </section>
          )}

          {/* LIVE SCREEN MIRRORING */}
          <section className="section" id="mirroring">
            <div className="section-heading">
              <div>
                <h2>Live screen mirroring</h2>
                <p>Control here with embedded preview, or open a separate scrcpy window</p>
              </div>

              <div className="heading-actions">
                <select
                  className="mirror-select"
                  value={selectedSerial}
                  onChange={event => {
                    setSelectedSerial(event.target.value);
                    setFrame('');
                    setMirrorError('');
                    setTouchError('');
                    setKeyboardError('');
                  }}
                >
                  <option value="">Select device</option>

                  {availableDevices.map(device => (
                    <option
                      key={device.serial}
                      value={device.serial}
                    >
                      {device.serial}
                    </option>
                  ))}
                </select>

                {!scrcpyRunning ? (
                  <button
                    className="secondary-btn"
                    disabled={!selectedSerial || scrcpyBusy}
                    onClick={handleStartScrcpy}
                    title="Open a separate native scrcpy window"
                  >
                    <Play size={15} />
                    {scrcpyBusy ? 'Starting…' : 'Open scrcpy'}
                  </button>
                ) : (
                  <button
                    className="secondary-btn"
                    disabled={scrcpyBusy}
                    onClick={handleStopScrcpy}
                    title="Close the scrcpy window without stopping the emulator"
                  >
                    <Square size={14} />
                    {scrcpyBusy ? 'Stopping…' : 'Stop scrcpy'}
                  </button>
                )}

                {!mirroring ? (
                  <button
                    className="primary-btn"
                    disabled={!selectedSerial}
                    onClick={() => {
                      setFrame('');
                      setMirrorError('');
                      setTouchError('');
                      setKeyboardError('');
                      setMirroring(true);
                    }}
                  >
                    <Play size={15} />
                    Start mirroring
                  </button>
                ) : (
                  <button
                    className="secondary-btn"
                    onClick={() => {
                      setMirroring(false);
                      setFrame('');
                      setMirrorError('');
                      setTouchError('');
                      setKeyboardError('');
                    }}
                  >
                    <Square size={14} />
                    Stop mirroring
                  </button>
                )}
              </div>
            </div>

            <div className="mirror-panel">
              <div className="mirror-toolbar">
                <span
                  className={`mirror-indicator ${mirroring ? 'active' : ''}`}
                />

                <strong>
                  {mirroring ? 'Mirroring active' : 'Mirroring stopped'}
                </strong>

                <span className="mirror-device-name">
                  {selectedSerial || 'No device selected'}
                </span>
              </div>

              <div className="mirror-stage">
                {frame ? (
                  <img
                    ref={mirrorImageRef}
                    className="mirror-screen"
                    src={frame}
                    alt="Interactive Android device screen"
                    draggable={false}
                    tabIndex={0}
                    onPointerDown={handleMirrorPointerDown}
                    onPointerUp={handleMirrorPointerUp}
                    onPointerCancel={handleMirrorPointerCancel}
                    onKeyDown={handleMirrorKeyDown}
                    style={{
                      cursor: mirroring ? 'crosshair' : 'default',
                      touchAction: 'none',
                      userSelect: 'none',
                      outline: 'none'
                    }}
                  />
                ) : (
                  <div className="mirror-placeholder">
                    <div className="mirror-placeholder-icon">
                      <Smartphone size={38} />
                    </div>

                    <strong>
                      {mirrorError
                        ? 'Screen preview unavailable'
                        : 'Your Android screen will appear here'}
                    </strong>

                    <p>
                      {mirrorError ||
                        (selectedSerial
                          ? 'Select Start mirroring to begin.'
                          : 'Connect a device and select it above.')}
                    </p>
                  </div>
                )}
              </div>

              {(touchError || keyboardError) && (
                <div
                  className="mirror-error"
                  style={{ padding: '10px 16px' }}
                >
                  {touchError || keyboardError}
                </div>
              )}

              <div className="mirror-footer">
                <span>
                  {mirroring
                    ? 'Click screen to focus · Type to enter text · Drag to swipe'
                    : 'Ready to connect'}
                </span>

                {mirrorError && (
                  <span className="mirror-error">{mirrorError}</span>
                )}
              </div>
            </div>
          </section>

          {/* VIRTUAL DEVICES */}
          <section className="section" id="instances">
            <div className="section-heading">
              <div>
                <h2>Virtual devices</h2>
                <p>Your configured Android Virtual Devices</p>
              </div>

              <div className="heading-actions">
                <div className="search-box">
                  <Search size={15} />

                  <input
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder="Search devices"
                  />
                </div>

                <button
                  className="secondary-btn"
                  onClick={() => window.androidDesk.openSdkManager()}
                >
                  <Settings2 size={15} />
                  SDK tools
                </button>
              </div>
            </div>

            <div className="device-list">
              {filteredAvds.length ? (
                filteredAvds.map(name => (
                  <div className="avd-row" key={name}>
                    <div className="phone-icon">
                      <Smartphone size={22} />
                    </div>

                    <div className="device-info">
                      <strong>{name}</strong>
                      <span>Android Virtual Device · Local profile</span>
                    </div>

                    <div className="device-state">
                      <i />
                      Available
                    </div>

                    <button
                      className="launch-btn"
                      disabled={!status.ready}
                      onClick={() =>
                        action(
                          () => window.androidDesk.startEmulator(name),
                          `Starting ${name}…`
                        )
                      }
                    >
                      <Play size={14} fill="currentColor" />
                      Launch
                    </button>
                  </div>
                ))
              ) : (
                <div className="empty-state">
                  <div className="empty-icon">
                    <Monitor size={25} />
                  </div>

                  <strong>
                    {status.ready
                      ? 'No virtual devices yet'
                      : 'SDK setup required'}
                  </strong>

                  <p>
                    {status.ready
                      ? 'Create an Android Virtual Device in Android Studio Device Manager.'
                      : 'Once the SDK is installed, your virtual devices will appear here.'}
                  </p>

                  <a
                    href="https://developer.android.com/studio/run/managing-avds"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {status.ready
                      ? 'How to create an AVD'
                      : 'View setup instructions'}
                    <ChevronRight size={13} />
                  </a>
                </div>
              )}
            </div>
          </section>

          {/* CONNECTED DEVICES */}
          <section className="section" id="devices">
            <div className="section-heading">
              <div>
                <h2>Connected devices</h2>
                <p>
                  Physical and virtual devices available through ADB
                </p>
              </div>

              <button className="secondary-btn" onClick={refresh}>
                <RefreshCw size={15} />
                Refresh devices
              </button>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>DEVICE</th>
                    <th>TYPE</th>
                    <th>STATUS</th>
                    <th>IDENTIFIER</th>
                    <th>ACTIONS</th>
                  </tr>
                </thead>

                <tbody>
                  {status.devices.length ? (
                    status.devices.map(device => (
                      <tr key={device.serial}>
                        <td>
                          <div className="table-device">
                            <Smartphone size={17} />

                            <strong>{getDeviceModel(device)}</strong>
                          </div>
                        </td>

                        <td>
                          {getDeviceType(device)}
                        </td>

                        <td>
                          <span
                            className={`pill ${
                              device.state === 'device' ? 'good' : 'muted'
                            }`}
                          >
                            {device.state}
                          </span>
                        </td>

                        <td className="mono">{device.serial}</td>

                        <td>
                          <div className="row-actions">
                            <button
                              title="Open embedded mirroring"
                              disabled={device.state !== 'device'}
                              onClick={() => openEmbeddedMirror(device.serial)}
                            >
                              <Smartphone size={16} />
                            </button>

                            {scrcpySerial === device.serial ? (
                              <button
                                title="Stop scrcpy"
                                disabled={scrcpyBusy}
                                onClick={() => handleStopScrcpyFor(device.serial)}
                              >
                                <Square size={15} />
                              </button>
                            ) : (
                              <button
                                title="Open separate scrcpy window"
                                disabled={device.state !== 'device' || scrcpyBusy}
                                onClick={() => handleStartScrcpyFor(device.serial)}
                              >
                                <Play size={15} />
                              </button>
                            )}

                            <button
                              title="Install APK"
                              disabled={device.state !== 'device'}
                              onClick={() =>
                                action(
                                  () => window.androidDesk.installApk(device.serial),
                                  'APK installation completed.'
                                )
                              }
                            >
                              <ArrowDownToLine size={16} />
                            </button>

                            <button
                              title="Capture screenshot"
                              disabled={device.state !== 'device'}
                              onClick={() =>
                                action(
                                  () => window.androidDesk.screenshot(device.serial),
                                  'Screenshot saved to Pictures/AndroidStudioDesk.'
                                )
                              }
                            >
                              <Monitor size={16} />
                            </button>

                            {device.serial.startsWith('emulator-') && (
                              <button
                                title="Shut down"
                                onClick={() =>
                                  action(
                                    () => window.androidDesk.stopEmulator(device.serial),
                                    'Shutdown requested.'
                                  )
                                }
                              >
                                <Square size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="5">
                        <div className="table-empty">
                          No ADB devices connected. Start an emulator or
                          connect an Android phone with USB debugging enabled.
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* ACTIVITY LOG */}
          <section className="section activity-section">
            <div className="section-heading">
              <div>
                <h2>Activity log</h2>
                <p>Recent actions in this session</p>
              </div>

              <button
                className="text-btn"
                onClick={() => setLogs([])}
              >
                Clear log
              </button>
            </div>

            <div className="activity-box">
              {logs.length ? (
                logs.map((log, index) => (
                  <div className="log-row" key={index}>
                    <span className="log-time">{log.time}</span>
                    <span className={`log-dot ${log.level}`} />
                    <span>{log.message}</span>
                  </div>
                ))
              ) : (
                <div className="log-empty">
                  <Terminal size={16} />
                  No activity yet. Device actions will appear here.
                </div>
              )}
            </div>
          </section>

          <footer>
            ANDROID STUDIO DESK

            <span>
              Independent community project · Not affiliated with Google or BlueStacks
            </span>

            <span>v0.1.0 · Early development</span>
          </footer>
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
