
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, AlertCircle, AppWindow, ArrowDownToLine, ChevronRight,
  CircleHelp, Cpu, Download, FolderOpen, Gamepad2, HardDrive,
  Layers3, LogOut, Maximize2, Minimize2, Monitor, Play, Plus, RefreshCw, Search, Settings2,
  Smartphone, Square, Terminal, Volume2, VolumeX, Wifi, X
} from 'lucide-react';
import './styles.css';
import LoginPage from './components/LoginPage.jsx';
import MirrorKeymapOverlay from './components/MirrorKeymapOverlay.jsx';
import GameControlsPanel from './components/GameControlsPanel.jsx';
import PerformancePanel from './components/PerformancePanel.jsx';
import StreamCanvas from './components/StreamCanvas.jsx';
import { StreamAudioEngine } from './audio/StreamAudioEngine.js';
import { createBlankProfile, createControl } from './keymap/presets.js';
import { ANDROID_KEYCODE_MAP, getAndroidMetaState } from './keymap/androidKeycodes.js';
import { KeymapRuntime } from './keymap/runtime.js';

function App() {
  const [status, setStatus] = useState({
    ready: false,
    avds: [],
    devices: [],
    message: 'Checking Android SDKÃ¢â‚¬Â¦'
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

  // DEVICE INFORMATION
  const [deviceInfo, setDeviceInfo] = useState(null);
  const [deviceInfoBusy, setDeviceInfoBusy] = useState(false);
  const [deviceInfoError, setDeviceInfoError] = useState('');

  // APP MANAGEMENT
  const [apps, setApps] = useState([]);
  const [appsSerial, setAppsSerial] = useState('');
  const [appsBusy, setAppsBusy] = useState(false);
  const [appsError, setAppsError] = useState('');
  const [appsQuery, setAppsQuery] = useState('');
  const [appActionBusy, setAppActionBusy] = useState('');

  // GAME CONTROLS & KEYMAPPING
  const [keymapProfiles, setKeymapProfiles] = useState([]);
  const [activeProfileId, setActiveProfileId] = useState('');
  const [keymapMode, setKeymapMode] = useState('off'); // 'off' | 'edit' | 'play'
  const [overlayOpacity, setOverlayOpacity] = useState(() => {
    const saved = Number(localStorage.getItem('desk.hudOpacity'));
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.85;
  });
  const [hudScale, setHudScale] = useState(() => {
    const saved = Number(localStorage.getItem('desk.hudScale'));
    return Number.isFinite(saved) && saved >= 0.6 && saved <= 1.5 ? saved : 1;
  });
  const [legacyFallback, setLegacyFallback] = useState(false);

  useEffect(() => {
    try { localStorage.setItem('desk.hudOpacity', String(overlayOpacity)); } catch { /* ignore */ }
  }, [overlayOpacity]);

  useEffect(() => {
    try { localStorage.setItem('desk.hudScale', String(hudScale)); } catch { /* ignore */ }
  }, [hudScale]);
  const [selectedControlId, setSelectedControlId] = useState('');
  const [placementType, setPlacementType] = useState('');
  const [activeControlIds, setActiveControlIds] = useState(() => new Set());
  const [aimLocked, setAimLocked] = useState(false);

  // PERFORMANCE & AVD MANAGEMENT
  const [mirrorMode, setMirrorMode] = useState('stream'); // 'stream' (H.264) | 'png'
  const [mirrorFps, setMirrorFps] = useState(60); // 60, 90, 120
  const [streamResolution, setStreamResolution] = useState(1920); // 1280 (720p), 1920 (1080p), 2560 (1440p), 0 (Native)
  const [streamActive, setStreamActive] = useState(false);
  const [monitorHz, setMonitorHz] = useState(60);
  const [transportStatus, setTransportStatus] = useState('Disconnected');
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [showPerfHud, setShowPerfHud] = useState(true);
  const [streamMetrics, setStreamMetrics] = useState({
    streamFps: 0,
    renderHz: 0,
    decodeMs: 0,
    renderMs: 0,
    queueDepth: 0,
    droppedFrames: 0,
    decoderErrors: 0,
    latencyMs: 0,
    hwAccel: 'Probing'
  });
  const [deviceScreenSize, setDeviceScreenSize] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [telemetryBusy, setTelemetryBusy] = useState(false);
  const [telemetryError, setTelemetryError] = useState('');
  const [emulatorProfile, setEmulatorProfile] = useState('balanced');
  const [systemImages, setSystemImages] = useState([]);
  const [showCreateAvd, setShowCreateAvd] = useState(false);
  const [newAvdName, setNewAvdName] = useState('');
  const [newAvdImage, setNewAvdImage] = useState('');
  const [newAvdDevice, setNewAvdDevice] = useState('pixel_7');
  const [avdBusy, setAvdBusy] = useState(false);
  const [largeMirror, setLargeMirror] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showLargeSetup, setShowLargeSetup] = useState(false);
  const [audioMuted, setAudioMuted] = useState(() => localStorage.getItem('desk.audioMuted') === 'true');
  const [audioBoost, setAudioBoost] = useState(() => {
    const saved = Number(localStorage.getItem('desk.audioBoost'));
    return Number.isFinite(saved) && saved >= 1 && saved <= 4 ? saved : 1.5;
  });
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [activePage, setActivePage] = useState('overview');

  // LOCAL EMAIL ACCOUNT
  const [userState, setUserState] = useState({ activeUser: null, accounts: [] });
  const [authLoaded, setAuthLoaded] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const inFlight = useRef(false);
  const mirrorPanelRef = useRef(null);
  const audioEngineRef = useRef(null);
  const mirrorImageRef = useRef(null);
  const mirrorCanvasRef = useRef(null);
  const mirrorWrapRef = useRef(null);
  const pointerStartRef = useRef(null);
  const keymapRuntimeRef = useRef(null);
  const keymapStateRef = useRef({});
  const deviceScreenSizeRef = useRef(null);

  const handleCheckUpdate = useCallback(async (silent = false) => {
    try {
      const info = await window.androidDesk.checkUpdate?.();
      if (info) setUpdateInfo(info);
    } catch (error) {
      if (!silent) {
        setNotice(error?.message || 'Could not check for updates.');
      }
    }
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    if (!updateInfo?.downloadUrl || updatingApp) return;
    setUpdatingApp(true);
    try {
      await window.androidDesk.installUpdate?.(updateInfo.downloadUrl, updateInfo.assetName);
    } catch (error) {
      setNotice(error?.message || 'Failed to download update.');
    } finally {
      setUpdatingApp(false);
    }
  }, [updateInfo, updatingApp]);

  useEffect(() => {
    handleCheckUpdate(true);
  }, [handleCheckUpdate]);

  const applyUserPreferences = useCallback(user => {
    const data = user?.data;
    if (!data || typeof data !== 'object') return;
    if (Number.isFinite(Number(data.hudOpacity))) {
      setOverlayOpacity(Math.min(1, Math.max(0, Number(data.hudOpacity))));
    }
    if (Number.isFinite(Number(data.hudScale))) {
      setHudScale(Math.min(1.5, Math.max(0.6, Number(data.hudScale))));
    }
    if (typeof data.audioMuted === 'boolean') {
      setAudioMuted(data.audioMuted);
    }
    if (Number.isFinite(Number(data.audioBoost))) {
      setAudioBoost(Math.min(4, Math.max(1, Number(data.audioBoost))));
    }
    if (typeof data.activeProfileId === 'string' && data.activeProfileId) {
      setActiveProfileId(data.activeProfileId);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loadUser = async () => {
      try {
        if (window.androidDesk?.userGetState) {
          const state = await window.androidDesk.userGetState();
          if (!active) return;
          setUserState(state || { activeUser: null, accounts: [] });
          if (state?.activeUser) {
            applyUserPreferences(state.activeUser);
            setShowLogin(false);
          } else {
            setShowLogin(true);
          }
        } else {
          const raw = localStorage.getItem('desk.localUsers');
          const parsed = raw ? JSON.parse(raw) : { activeUser: null, accounts: [] };
          if (!active) return;
          setUserState(parsed);
          if (parsed?.activeUser) {
            applyUserPreferences(parsed.activeUser);
            setShowLogin(false);
          } else {
            setShowLogin(true);
          }
        }
      } catch {
        if (active) setShowLogin(true);
      } finally {
        if (active) setAuthLoaded(true);
      }
    };
    loadUser();
    return () => { active = false; };
  }, [applyUserPreferences]);

  const handleUserRegister = useCallback(async (email, password, name) => {
    setAuthBusy(true);
    setAuthError('');
    try {
      let nextState;
      if (window.androidDesk?.userRegister) {
        nextState = await window.androidDesk.userRegister(email, password, name);
      } else {
        const normalized = String(email || '').trim().toLowerCase();
        if (userState.accounts.some(a => a.email === normalized)) {
          throw new Error('An account with this email already exists. Please sign in.');
        }
        const now = new Date().toISOString();
        const account = {
          email: normalized,
          name: name || normalized.split('@')[0],
          password,
          createdAt: now,
          lastLoginAt: now,
          data: {}
        };
        const accounts = [account, ...userState.accounts];
        nextState = { activeUser: account, accounts };
        localStorage.setItem('desk.localUsers', JSON.stringify(nextState));
      }
      setUserState(nextState);
      if (nextState?.activeUser) {
        applyUserPreferences(nextState.activeUser);
      }
      setShowLogin(false);
    } catch (error) {
      setAuthError(error?.message || 'Could not create account.');
    } finally {
      setAuthBusy(false);
    }
  }, [applyUserPreferences, userState.accounts]);

  const handleUserLogin = useCallback(async (email, password) => {
    setAuthBusy(true);
    setAuthError('');
    try {
      let nextState;
      if (window.androidDesk?.userLogin) {
        nextState = await window.androidDesk.userLogin(email, password);
      } else {
        const normalized = String(email || '').trim().toLowerCase();
        const existing = userState.accounts.find(a => a.email === normalized);
        if (!existing) {
          throw new Error('No account found for this email. Please create an account first.');
        }
        if (existing.password !== password) {
          throw new Error('Incorrect email or password.');
        }
        const updated = { ...existing, lastLoginAt: new Date().toISOString() };
        const accounts = [updated, ...userState.accounts.filter(a => a.email !== normalized)];
        nextState = { activeUser: updated, accounts };
        localStorage.setItem('desk.localUsers', JSON.stringify(nextState));
      }
      setUserState(nextState);
      if (nextState?.activeUser) {
        applyUserPreferences(nextState.activeUser);
      }
      setShowLogin(false);
    } catch (error) {
      setAuthError(error?.message || 'Could not sign in.');
    } finally {
      setAuthBusy(false);
    }
  }, [applyUserPreferences, userState.accounts]);

  const handleRequestOtp = useCallback(async email => {
    setAuthBusy(true);
    setAuthError('');
    try {
      if (window.androidDesk?.userRequestOtp) {
        return await window.androidDesk.userRequestOtp(email);
      }
      const normalized = String(email || '').trim().toLowerCase();
      const existing = userState.accounts.find(a => a.email === normalized);
      if (!existing) {
        throw new Error('No account found for this email.');
      }
      const otp = String(Math.floor(100000 + Math.random() * 900000));
      const accounts = userState.accounts.map(a =>
        a.email === normalized ? { ...a, resetOtp: otp, resetOtpExpiresAt: Date.now() + 600000 } : a
      );
      const nextState = { activeUser: userState.activeUser, accounts };
      localStorage.setItem('desk.localUsers', JSON.stringify(nextState));
      setUserState(nextState);
      return { email: normalized, otp };
    } catch (error) {
      setAuthError(error?.message || 'Could not generate OTP.');
      return null;
    } finally {
      setAuthBusy(false);
    }
  }, [userState.accounts, userState.activeUser]);

  const handleResetPassword = useCallback(async (email, otp, newPassword) => {
    setAuthBusy(true);
    setAuthError('');
    try {
      let nextState;
      if (window.androidDesk?.userResetPassword) {
        nextState = await window.androidDesk.userResetPassword(email, otp, newPassword);
      } else {
        const normalized = String(email || '').trim().toLowerCase();
        const existing = userState.accounts.find(a => a.email === normalized);
        if (!existing) throw new Error('No account found for this email.');
        if (existing.resetOtp !== String(otp || '').trim()) throw new Error('Invalid OTP code.');
        const updated = {
          ...existing,
          password: newPassword,
          resetOtp: undefined,
          resetOtpExpiresAt: undefined,
          lastLoginAt: new Date().toISOString()
        };
        const accounts = [updated, ...userState.accounts.filter(a => a.email !== normalized)];
        nextState = { activeUser: updated, accounts };
        localStorage.setItem('desk.localUsers', JSON.stringify(nextState));
      }
      setUserState(nextState);
      if (nextState?.activeUser) {
        applyUserPreferences(nextState.activeUser);
      }
      setShowLogin(false);
    } catch (error) {
      setAuthError(error?.message || 'Could not reset password.');
    } finally {
      setAuthBusy(false);
    }
  }, [applyUserPreferences, userState.accounts]);

  const handleUserLogout = useCallback(async () => {
    setAuthBusy(true);
    try {
      if (window.androidDesk?.userLogout) {
        const nextState = await window.androidDesk.userLogout();
        setUserState(nextState);
      } else {
        const nextState = { activeUser: null, accounts: userState.accounts };
        localStorage.setItem('desk.localUsers', JSON.stringify(nextState));
        setUserState(nextState);
      }
      setShowLogin(true);
    } finally {
      setAuthBusy(false);
    }
  }, [userState.accounts]);

  const handleRemoveAccount = useCallback(async email => {
    setAuthBusy(true);
    try {
      if (window.androidDesk?.userRemove) {
        const nextState = await window.androidDesk.userRemove(email);
        setUserState(nextState);
      } else {
        const accounts = userState.accounts.filter(a => a.email !== email);
        const activeUser = userState.activeUser?.email === email ? null : userState.activeUser;
        const nextState = { activeUser, accounts };
        localStorage.setItem('desk.localUsers', JSON.stringify(nextState));
        setUserState(nextState);
      }
    } finally {
      setAuthBusy(false);
    }
  }, [userState.accounts, userState.activeUser]);

  useEffect(() => {
    const email = userState.activeUser?.email;
    if (!email) return;
    const payload = {
      hudOpacity: overlayOpacity,
      hudScale,
      audioMuted,
      audioBoost,
      activeProfileId
    };
    const timer = setTimeout(() => {
      if (window.androidDesk?.userSaveData) {
        window.androidDesk.userSaveData(email, payload).catch(() => {});
      } else {
        try {
          const accounts = userState.accounts.map(a =>
            a.email === email ? { ...a, data: { ...(a.data || {}), ...payload } } : a
          );
          const activeUser = { ...userState.activeUser, data: { ...(userState.activeUser.data || {}), ...payload } };
          localStorage.setItem('desk.localUsers', JSON.stringify({ activeUser, accounts }));
        } catch { /* ignore */ }
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [userState.activeUser?.email, overlayOpacity, hudScale, audioMuted, audioBoost, activeProfileId]);

  useEffect(() => {
    try { localStorage.setItem('desk.audioMuted', String(audioMuted)); } catch { /* ignore */ }
    audioEngineRef.current?.setMuted(audioMuted);
  }, [audioMuted]);

  useEffect(() => {
    try { localStorage.setItem('desk.audioBoost', String(audioBoost)); } catch { /* ignore */ }
    audioEngineRef.current?.setBoost(audioBoost);
  }, [audioBoost]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!largeMirror) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape' && keymapMode !== 'play' && !document.fullscreenElement) {
        setLargeMirror(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [largeMirror, keymapMode]);

  const toggleLargeMirror = useCallback(() => {
    setLargeMirror(prev => {
      const next = !prev;
      if (!next) {
        setShowLargeSetup(false);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }
      return next;
    });
  }, []);

  const toggleFullscreenMirror = useCallback(async () => {
    const panel = mirrorPanelRef.current;
    if (!panel) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        setLargeMirror(true);
        await panel.requestFullscreen();
      }
    } catch {
      setLargeMirror(prev => !prev);
    }
  }, []);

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

    window.androidDesk.keymapListProfiles?.().then(result => {
      const list = result?.profiles || [];
      setKeymapProfiles(list);
      if (list.length) {
        setActiveProfileId(prev => prev || list[0].id);
      }
    }).catch(() => {});

    window.androidDesk.listSystemImages?.().then(result => {
      const imgs = result?.images || [];
      setSystemImages(imgs);
      if (imgs.length) {
        setNewAvdImage(prev => prev || imgs[0].packageName);
      }
    }).catch(() => {});

    window.androidDesk.getPerformanceTelemetry?.('').then(result => {
      if (result) setTelemetry(result);
    }).catch(() => {});

    const unsubscribe = window.androidDesk.onLog(entry => {
      setLogs(previous => [entry, ...previous].slice(0, 30));
    });

    return unsubscribe;
  }, [refresh]);

  const activeProfile = keymapProfiles.find(p => p.id === activeProfileId) || keymapProfiles[0] || null;

  keymapStateRef.current = {
    serial: selectedSerial,
    profile: activeProfile,
    legacyFallback,
    mode: keymapMode,
    mirroring,
    mirrorMode
  };

  deviceScreenSizeRef.current = deviceScreenSize;

  useEffect(() => {
    const runtime = new KeymapRuntime({
      api: window.androidDesk,
      getSerial: () => keymapStateRef.current.serial,
      getScreenSize: () => {
        if (keymapStateRef.current.mirrorMode === 'stream') {
          const canvas = mirrorCanvasRef.current;
          if (canvas?.width && canvas?.height) {
            return { width: canvas.width, height: canvas.height };
          }
        }
        const img = mirrorImageRef.current;
        if (img?.naturalWidth && img?.naturalHeight) {
          return { width: img.naturalWidth, height: img.naturalHeight };
        }
        if (deviceScreenSizeRef.current?.width && deviceScreenSizeRef.current?.height) {
          return deviceScreenSizeRef.current;
        }
        return null;
      },
      getProfile: () => keymapStateRef.current.profile,
      getLegacyFallback: () => keymapStateRef.current.legacyFallback,
      getPointerLockElement: () => mirrorWrapRef.current,
      onActiveChange: ids => setActiveControlIds(ids),
      onAimLockChange: locked => setAimLocked(locked),
      onError: message => setTouchError(message)
    });
    keymapRuntimeRef.current = runtime;

    const onPointerLockChange = () => runtime.handlePointerLockChange();
    const onBlur = () => runtime.releaseAll();
    const onWindowMouseUp = event => {
      if (keymapStateRef.current.mode === 'play') {
        runtime.handleMouseUp(event);
      }
    };
    const onWindowKeyDown = event => {
      if (keymapStateRef.current.mode !== 'play') return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) return;
      if (mirrorWrapRef.current?.contains(event.target)) return;
      runtime.handleKeyDown(event);
    };
    const onWindowKeyUp = event => {
      if (keymapStateRef.current.mode === 'play') {
        runtime.handleKeyUp(event);
      }
    };
    const onWindowMouseMove = event => {
      if (
        keymapStateRef.current.mode === 'play' &&
        runtime.freeLookState?.active &&
        !document.pointerLockElement &&
        !mirrorWrapRef.current?.contains(event.target)
      ) {
        runtime.handleMouseMove(event);
      }
    };
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('keydown', onWindowKeyDown);
    window.addEventListener('keyup', onWindowKeyUp);
    window.addEventListener('mousemove', onWindowMouseMove);

    return () => {
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('mousemove', onWindowMouseMove);
      runtime.releaseAll();
    };
  }, []);

  useEffect(() => {
    if (keymapMode !== 'play' || !mirroring || !selectedSerial) {
      keymapRuntimeRef.current?.releaseAll();
    }
  }, [keymapMode, mirroring, selectedSerial]);

  // ==========================================
  // LIVE SCREEN MIRRORING (H.264 STREAM + PNG FALLBACK)
  // ==========================================

  useEffect(() => {
    const syncDisplay = () => {
      window.androidDesk?.getDisplayInfo?.().then(info => {
        if (info?.displayFrequency) {
          setMonitorHz(Number(info.displayFrequency) || 60);
        }
      }).catch(() => {});
    };
    syncDisplay();
    window.addEventListener('focus', syncDisplay);
    window.addEventListener('resize', syncDisplay);
    return () => {
      window.removeEventListener('focus', syncDisplay);
      window.removeEventListener('resize', syncDisplay);
    };
  }, []);

  useEffect(() => {
    if (!mirroring || !selectedSerial) {
      setStreamActive(false);
      setTransportStatus('Disconnected');
      setStreamMetrics({
        streamFps: 0,
        renderHz: 0,
        decodeMs: 0,
        renderMs: 0,
        queueDepth: 0,
        droppedFrames: 0,
        decoderErrors: 0,
        latencyMs: 0,
        hwAccel: 'Probing'
      });
      return;
    }

    if (mirrorMode === 'stream') {
      let active = true;
      let reconnectTimer = 0;
      setMirrorError('');
      setFrame('');
      setTransportStatus(reconnectNonce > 0 ? 'Reconnecting' : 'Connecting');

      const audioEngine = new StreamAudioEngine();
      audioEngine.setMuted(audioMuted);
      audioEngine.setBoost(audioBoost);
      audioEngineRef.current = audioEngine;

      const unsubClosed = window.androidDesk.onStreamClosed?.(payload => {
        if (active && payload?.serial === selectedSerial) {
          setStreamActive(false);
          setTransportStatus('Reconnecting');
          setMirrorError(`Stream interrupted (${payload.reason || 'closed'}). Reconnectingâ€¦`);
          reconnectTimer = setTimeout(() => {
            if (active) setReconnectNonce(n => n + 1);
          }, 900);
        }
      });

      const unsubAudio = window.androidDesk.onAudioPacket?.(packet => {
        if (active && packet?.serial === selectedSerial) {
          audioEngine.pushPcm(packet.data);
        }
      });

      const startTimer = setTimeout(() => {
        if (!active) return;
        const streamBitRate =
          streamResolution === 1280
            ? 8_000_000
            : streamResolution === 1920
              ? 14_000_000
              : 20_000_000;
        window.androidDesk
          .startStream(selectedSerial, {
            maxFps: mirrorFps,
            maxSize: streamResolution,
            bitRate: streamBitRate,
            audio: true
          })
          .then(info => {
            if (!active) return;
            if (info?.screenWidth && info?.screenHeight) {
              setDeviceScreenSize({ width: info.screenWidth, height: info.screenHeight });
            }
            setStreamActive(true);
            setTransportStatus('Connected');
            setMirrorError('');
          })
          .catch(error => {
            if (!active) return;
            setStreamActive(false);
            setTransportStatus('Error');
            setMirrorError(error?.message || 'H.264 stream failed; switching to PNG fallback.');
            setMirrorMode('png');
          });
      }, 20);

      return () => {
        active = false;
        clearTimeout(startTimer);
        clearTimeout(reconnectTimer);
        setStreamActive(false);
        unsubClosed?.();
        unsubAudio?.();
        audioEngine.dispose();
        if (audioEngineRef.current === audioEngine) {
          audioEngineRef.current = null;
        }
        window.androidDesk.stopStream?.(selectedSerial).catch(() => {});
      };
    }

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

    const intervalMs = 500;
    const timer = setInterval(capture, intervalMs);

    return () => {
      active = false;
      clearInterval(timer);
      inFlight.current = false;
    };
  }, [mirroring, selectedSerial, mirrorMode, mirrorFps, streamResolution, reconnectNonce]);

  // ==========================================
  // MOUSE COORDINATE CONVERSION
  // ==========================================

  const getAndroidCoordinates = (clientX, clientY) => {
    const isStream = mirrorMode === 'stream';
    const surface = isStream ? mirrorCanvasRef.current : mirrorImageRef.current;
    if (!surface) return null;

    const targetWidth = isStream ? surface.width : surface.naturalWidth;
    const targetHeight = isStream ? surface.height : surface.naturalHeight;

    if (!targetWidth || !targetHeight) return null;

    const rect = surface.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    const x = Math.round(((clientX - rect.left) / rect.width) * targetWidth);
    const y = Math.round(((clientY - rect.top) / rect.height) * targetHeight);

    return {
      x: Math.max(0, Math.min(targetWidth - 1, x)),
      y: Math.max(0, Math.min(targetHeight - 1, y)),
      width: targetWidth,
      height: targetHeight
    };
  };

  // ==========================================
  // MOUSE CLICK, DRAG, SCROLL (SCRCPY-STYLE)
  // ==========================================

  const handleMirrorPointerDown = event => {
    if (!mirroring || !selectedSerial || (!streamActive && !frame)) return;

    event.currentTarget.focus();
    audioEngineRef.current?.resume();

    if (keymapMode === 'play' && keymapRuntimeRef.current?.isMouseEventMapped(event)) {
      event.preventDefault();
      return;
    }

    if (event.button === 2) {
      event.preventDefault();
      window.androidDesk.mirrorBackOrScreenOn?.(selectedSerial).catch(() => {});
      return;
    }

    if (event.button !== 0) return;

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    const pt = getAndroidCoordinates(event.clientX, event.clientY);
    if (!pt) return;

    pointerStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      time: Date.now(),
      streamDown: mirrorMode === 'stream' && streamActive,
      lastPt: pt
    };

    if (mirrorMode === 'stream' && streamActive) {
      setTouchError('');
      window.androidDesk.mirrorTouch?.(selectedSerial, 0, 0, pt.x, pt.y, pt.width, pt.height).catch(err => {
        setTouchError(err?.message || 'Android touch input failed.');
      });
    }
  };

  const handleMirrorMouseDown = event => {
    if (!mirroring || !selectedSerial || (!streamActive && !frame)) return;
    if (keymapMode === 'play') {
      keymapRuntimeRef.current?.handleMouseDown(event);
    }
  };

  const handleMirrorMouseUp = event => {
    if (keymapMode === 'play') {
      keymapRuntimeRef.current?.handleMouseUp(event);
    }
  };

  const handleMirrorPointerMove = event => {
    const start = pointerStartRef.current;
    if (!start?.streamDown || !mirroring || !selectedSerial) return;
    const pt = getAndroidCoordinates(event.clientX, event.clientY);
    if (!pt) return;
    start.lastPt = pt;
    window.androidDesk.mirrorTouch?.(selectedSerial, 2, 0, pt.x, pt.y, pt.width, pt.height).catch(() => {});
  };

  const handleMirrorPointerUp = async event => {
    if (keymapMode === 'play' && keymapRuntimeRef.current?.isMouseEventMapped(event)) {
      pointerStartRef.current = null;
      return;
    }

    const start = pointerStartRef.current;
    pointerStartRef.current = null;

    if (!start || !mirroring || !selectedSerial) return;

    if (start.streamDown) {
      const pt = getAndroidCoordinates(event.clientX, event.clientY) || start.lastPt;
      if (pt) {
        window.androidDesk.mirrorTouch?.(selectedSerial, 1, 0, pt.x, pt.y, pt.width, pt.height).catch(err => {
          setTouchError(err?.message || 'Android touch input failed.');
        });
      }
      return;
    }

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
          from.y,
          from.width,
          from.height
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
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (start?.streamDown && selectedSerial && start.lastPt) {
      const pt = start.lastPt;
      window.androidDesk.mirrorTouch?.(selectedSerial, 1, 0, pt.x, pt.y, pt.width, pt.height).catch(() => {});
    }
  };

  const handleMirrorWheel = event => {
    if (!mirroring || !selectedSerial || mirrorMode !== 'stream' || !streamActive) return;
    const pt = getAndroidCoordinates(event.clientX, event.clientY);
    if (!pt) return;
    event.preventDefault();
    const hScroll = event.deltaX ? -Math.sign(event.deltaX) * Math.min(1, Math.abs(event.deltaX) / 120) : 0;
    const vScroll = event.deltaY ? -Math.sign(event.deltaY) * Math.min(1, Math.abs(event.deltaY) / 120) : 0;
    window.androidDesk.mirrorScroll?.(selectedSerial, pt.x, pt.y, pt.width, pt.height, hScroll, vScroll).catch(() => {});
  };

  // ==========================================
  // KEYBOARD CONTROL
  // ==========================================

  const handleMirrorKeyDown = async event => {
    if (!mirroring || !selectedSerial) return;

    if (keymapMode === 'play' && keymapRuntimeRef.current?.handleKeyDown(event)) {
      return;
    }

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

      if (mirrorMode === 'stream' && streamActive) {
        // Send printable characters (without Ctrl/Alt) via scrcpy INJECT_TEXT for exact symbols/case.
        if (key.length === 1 && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          await window.androidDesk.mirrorText(selectedSerial, key);
          return;
        }

        const androidCode = ANDROID_KEYCODE_MAP[event.code];
        if (androidCode) {
          event.preventDefault();
          const meta = getAndroidMetaState(event);
          await window.androidDesk.mirrorKeyEvent?.(selectedSerial, 0, androidCode, event.repeat ? 1 : 0, meta);
          return;
        }
      }

      // Ctrl+A (PNG fallback)
      if (event.ctrlKey && key.toLowerCase() === 'a') {
        event.preventDefault();

        await window.androidDesk.mirrorKey(
          selectedSerial,
          'CTRL+A'
        );

        return;
      }

      // Supported special keys (PNG fallback).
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

  const handleMirrorKeyUp = event => {
    if (keymapMode === 'play' && keymapRuntimeRef.current?.handleKeyUp(event)) {
      return;
    }
    if (mirroring && selectedSerial && mirrorMode === 'stream' && streamActive) {
      if (event.key.length === 1 && !event.ctrlKey && !event.altKey) return;
      const androidCode = ANDROID_KEYCODE_MAP[event.code];
      if (androidCode) {
        event.preventDefault();
        window.androidDesk.mirrorKeyEvent?.(selectedSerial, 1, androidCode, 0, getAndroidMetaState(event)).catch(() => {});
      }
    }
  };

  const handleMirrorMouseMove = event => {
    if (keymapMode === 'play') {
      keymapRuntimeRef.current?.handleMouseMove(event);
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
      await window.androidDesk.startScrcpy(serial, { maxFps: mirrorFps });
      setScrcpySerial(serial);
      setNotice(`scrcpy opened for ${serial} (${mirrorFps} FPS cap).`);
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
  // DEVICE INFORMATION
  // ==========================================

  const handleDeviceInfo = async serial => {
    if (!serial || deviceInfoBusy) return;

    setDeviceInfoBusy(true);
    setDeviceInfoError('');
    setDeviceInfo(null);

    try {
      const result = await window.androidDesk.getDeviceInfo(serial);
      setDeviceInfo(result);
      document.getElementById('device-info-panel')?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest'
      });
    } catch (error) {
      setDeviceInfoError(error.message || 'Could not load device information.');
    } finally {
      setDeviceInfoBusy(false);
    }
  };

  // ==========================================
  // APP MANAGEMENT
  // ==========================================

  const handleLoadApps = async (serial = selectedSerial) => {
    if (!serial || appsBusy) return;
    setAppsBusy(true);
    setAppsError('');
    setAppsSerial(serial);
    try {
      const result = await window.androidDesk.listApps(serial);
      setApps(result.apps || []);
      setNotice(`Loaded ${result.count || 0} installed apps.`);
    } catch (error) {
      setAppsError(error.message || 'Could not load installed apps.');
      setApps([]);
    } finally {
      setAppsBusy(false);
    }
  };

  const handleLaunchApp = async packageName => {
    if (!appsSerial || !packageName || appActionBusy) return;
    setAppActionBusy(packageName);
    setAppsError('');
    try {
      await window.androidDesk.launchApp(appsSerial, packageName);
      const matchedProfile = keymapProfiles.find(p => p.packageName === packageName);
      if (matchedProfile) {
        setActiveProfileId(matchedProfile.id);
        setNotice(`Launch requested: ${packageName} Ã‚Â· Loaded keymap "${matchedProfile.name}"`);
      } else {
        setNotice(`Launch requested: ${packageName}`);
      }
    } catch (error) {
      setAppsError(error.message || `Could not launch ${packageName}.`);
    } finally {
      setAppActionBusy('');
    }
  };

  const handleUninstallApp = async packageName => {
    if (!appsSerial || !packageName || appActionBusy) return;
    const confirmed = window.confirm(
      `Uninstall ${packageName} from ${appsSerial}? This removes the app from the connected device.`
    );
    if (!confirmed) return;
    setAppActionBusy(packageName);
    setAppsError('');
    try {
      await window.androidDesk.uninstallApp(appsSerial, packageName);
      setApps(previous => previous.filter(app => app.packageName !== packageName));
      setNotice(`Uninstalled ${packageName}.`);
    } catch (error) {
      setAppsError(error.message || `Could not uninstall ${packageName}.`);
    } finally {
      setAppActionBusy('');
    }
  };

  const filteredApps = apps.filter(app =>
    `${app.name} ${app.packageName}`.toLowerCase().includes(appsQuery.toLowerCase())
  );

  // ==========================================
  // GAME CONTROLS & KEYMAPPING HANDLERS
  // ==========================================

  const handleUpdateProfile = nextProfile => {
    setKeymapProfiles(prev =>
      prev.map(p => (p.id === nextProfile.id ? nextProfile : p))
    );
  };

  const handleSaveProfile = async profile => {
    try {
      const result = await window.androidDesk.keymapSaveProfile(profile);
      if (result?.profiles) setKeymapProfiles(result.profiles);
      if (result?.profile) setActiveProfileId(result.profile.id);
      setNotice(`Saved keymap profile: ${profile.name}`);
    } catch (error) {
      setNotice(error.message || 'Could not save keymap profile.');
    }
  };

  const handleCreateProfile = async () => {
    const blank = createBlankProfile(`Custom Profile ${keymapProfiles.length + 1}`);
    try {
      const result = await window.androidDesk.keymapSaveProfile(blank);
      if (result?.profiles) setKeymapProfiles(result.profiles);
      if (result?.profile) {
        setActiveProfileId(result.profile.id);
        setSelectedControlId('');
      }
      setNotice(`Created ${blank.name}`);
    } catch (error) {
      setNotice(error.message || 'Could not create profile.');
    }
  };

  const handleDuplicateProfile = async () => {
    if (!activeProfile) return;
    const copy = {
      ...activeProfile,
      id: `profile-${Date.now().toString(36)}`,
      name: `${activeProfile.name} (Copy)`,
      controls: (activeProfile.controls || []).map(c => ({ ...c }))
    };
    try {
      const result = await window.androidDesk.keymapSaveProfile(copy);
      if (result?.profiles) setKeymapProfiles(result.profiles);
      if (result?.profile) setActiveProfileId(result.profile.id);
      setNotice(`Duplicated profile: ${copy.name}`);
    } catch (error) {
      setNotice(error.message || 'Could not duplicate profile.');
    }
  };

  const handleDeleteProfile = async () => {
    if (!activeProfile) return;
    if (!window.confirm(`Delete keymap profile "${activeProfile.name}"?`)) return;
    try {
      const result = await window.androidDesk.keymapDeleteProfile(activeProfile.id);
      const list = result?.profiles || [];
      setKeymapProfiles(list);
      setActiveProfileId(list[0]?.id || '');
      setSelectedControlId('');
      setNotice(`Deleted ${activeProfile.name}`);
    } catch (error) {
      setNotice(error.message || 'Could not delete profile.');
    }
  };

  const handleResetDefaults = async () => {
    if (!window.confirm('Reset all keymap profiles to the built-in presets?')) return;
    try {
      const result = await window.androidDesk.keymapResetDefaults();
      const list = result?.profiles || [];
      setKeymapProfiles(list);
      setActiveProfileId(list[0]?.id || '');
      setSelectedControlId('');
      setNotice('Reset keymap profiles to defaults.');
    } catch (error) {
      setNotice(error.message || 'Could not reset profiles.');
    }
  };

  const handleImportProfile = async () => {
    try {
      const result = await window.androidDesk.keymapImportProfile();
      if (result?.canceled) return;
      if (result?.profiles) setKeymapProfiles(result.profiles);
      if (result?.profile) setActiveProfileId(result.profile.id);
      setNotice(`Imported keymap profile: ${result?.profile?.name || 'Profile'}`);
    } catch (error) {
      setNotice(error.message || 'Could not import keymap profile.');
    }
  };

  const handleExportProfile = async profile => {
    try {
      const result = await window.androidDesk.keymapExportProfile(profile);
      if (!result?.canceled) {
        setNotice(`Exported keymap profile: ${profile.name}`);
      }
    } catch (error) {
      setNotice(error.message || 'Could not export keymap profile.');
    }
  };

  const handleAddControl = (type, x = 0.5, y = 0.5) => {
    if (!activeProfile) return;
    const ctrl = createControl(type, x, y);
    handleUpdateProfile({
      ...activeProfile,
      controls: [...(activeProfile.controls || []), ctrl]
    });
    setSelectedControlId(ctrl.id);
    setPlacementType('');
  };

  const handleMoveControl = (controlId, handleKind, x, y) => {
    if (!activeProfile) return;
    handleUpdateProfile({
      ...activeProfile,
      controls: (activeProfile.controls || []).map(ctrl => {
        if (ctrl.id !== controlId) return ctrl;
        if (handleKind === 'swipeEnd') return { ...ctrl, endX: x, endY: y };
        if (handleKind === 'fire') return { ...ctrl, fireX: x, fireY: y };
        if (handleKind === 'scope') return { ...ctrl, scopeX: x, scopeY: y };
        if (handleKind === 'freelook') return { ...ctrl, freeLookX: x, freeLookY: y };
        return { ...ctrl, x, y };
      })
    });
  };

  const handleUpdateControl = (controlId, patch) => {
    if (!activeProfile) return;
    handleUpdateProfile({
      ...activeProfile,
      controls: (activeProfile.controls || []).map(ctrl =>
        ctrl.id === controlId ? { ...ctrl, ...patch } : ctrl
      )
    });
  };

  const handleDeleteControl = controlId => {
    if (!activeProfile) return;
    handleUpdateProfile({
      ...activeProfile,
      controls: (activeProfile.controls || []).filter(ctrl => ctrl.id !== controlId)
    });
    if (selectedControlId === controlId) setSelectedControlId('');
  };

  const handleSampleTelemetry = async (serial = selectedSerial) => {
    setTelemetryBusy(true);
    setTelemetryError('');
    try {
      const result = await window.androidDesk.getPerformanceTelemetry(serial || '');
      setTelemetry(result);
    } catch (error) {
      setTelemetryError(error.message || 'Unable to sample performance telemetry.');
    } finally {
      setTelemetryBusy(false);
    }
  };

  const handleCreateAvd = async event => {
    event.preventDefault();
    if (!newAvdName.trim() || !newAvdImage || avdBusy) return;
    setAvdBusy(true);
    try {
      await window.androidDesk.createAvd(newAvdName.trim(), newAvdImage, newAvdDevice);
      setNotice(`Created virtual device: ${newAvdName.trim()}`);
      setNewAvdName('');
      setShowCreateAvd(false);
      await refresh();
    } catch (error) {
      setNotice(error.message || 'Could not create virtual device.');
    } finally {
      setAvdBusy(false);
    }
  };

  const handleDeleteAvd = async name => {
    if (!window.confirm(`Delete virtual device "${name}"?`)) return;
    setAvdBusy(true);
    try {
      await window.androidDesk.deleteAvd(name);
      setNotice(`Deleted virtual device: ${name}`);
      await refresh();
    } catch (error) {
      setNotice(error.message || 'Could not delete virtual device.');
    } finally {
      setAvdBusy(false);
    }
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

  if (authLoaded && showLogin) {
    return (
      <LoginPage
        accounts={userState.accounts}
        onLogin={handleUserLogin}
        onRegister={handleUserRegister}
        onRequestOtp={handleRequestOtp}
        onResetPassword={handleResetPassword}
        onRemoveAccount={handleRemoveAccount}
        onSkip={() => setShowLogin(false)}
        busy={authBusy}
        error={authError}
      />
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Layers3 size={21} />
          </div>

          <div>
            <strong>EmuDesk</strong>
            <span>ANDROID SCREEN MIRRORING &amp; GAMING</span>
          </div>
        </div>

        <div className="nav-label">WORKSPACE</div>

        <button
          className={`nav-item ${activePage === 'overview' ? 'active' : ''}`}
          onClick={() => setActivePage('overview')}
        >
          <span className="nav-icon-chip chip-cyan"><AppWindow size={16} /></span>
          <span className="nav-copy">
            <strong>Overview</strong>
            <small>Mirror &amp; live status</small>
          </span>
          {activePage === 'overview' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'devices' ? 'active' : ''}`}
          onClick={() => setActivePage('devices')}
        >
          <span className="nav-icon-chip chip-indigo"><Smartphone size={16} /></span>
          <span className="nav-copy">
            <strong>Devices</strong>
            <small>USB &amp; Wi-Fi phones</small>
          </span>
          {activePage === 'devices' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'apps' ? 'active' : ''}`}
          onClick={() => setActivePage('apps')}
        >
          <span className="nav-icon-chip chip-emerald"><Download size={16} /></span>
          <span className="nav-copy">
            <strong>App management</strong>
            <small>APKs &amp; installed apps</small>
          </span>
          {activePage === 'apps' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'instances' ? 'active' : ''}`}
          onClick={() => setActivePage('instances')}
        >
          <span className="nav-icon-chip chip-amber"><Monitor size={16} /></span>
          <span className="nav-copy">
            <strong>Virtual devices</strong>
            <small>Android AVD emulators</small>
          </span>
          {activePage === 'instances' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'controls' ? 'active' : ''}`}
          onClick={() => setActivePage('controls')}
        >
          <span className="nav-icon-chip chip-pink"><Gamepad2 size={16} /></span>
          <span className="nav-copy">
            <strong>Game controls</strong>
            <small>Keymaps &amp; Free Look</small>
          </span>
          {keymapMode !== 'off' && (
            <span className="pill good" style={{ marginLeft: 'auto', fontSize: 8, padding: '2px 5px' }}>
              {keymapMode === 'play' ? 'PLAY' : 'EDIT'}
            </span>
          )}
        </button>

        <div className="nav-label tools-label">TOOLS</div>

        <button
          className="nav-item"
          onClick={() => window.androidDesk.openSdkManager()}
        >
          <span className="nav-icon-chip chip-slate"><FolderOpen size={16} /></span>
          <span className="nav-copy">
            <strong>SDK location</strong>
            <small>Open Android tools</small>
          </span>
        </button>

        <button
          className={`nav-item ${activePage === 'performance' ? 'active' : ''}`}
          onClick={() => {
            setActivePage('performance');
            handleSampleTelemetry();
          }}
        >
          <span className="nav-icon-chip chip-violet"><Cpu size={16} /></span>
          <span className="nav-copy">
            <strong>Performance</strong>
            <small>FPS, CPU &amp; battery</small>
          </span>
          {activePage === 'performance' && <span className="nav-dot" />}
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

          <div
            className="profile"
            onClick={() => setShowLogin(true)}
            title={userState.activeUser ? `Signed in as ${userState.activeUser.email}` : 'Sign in with email'}
            style={{ cursor: 'pointer' }}
          >
            <div className="avatar">
              {userState.activeUser
                ? (userState.activeUser.name || userState.activeUser.email).slice(0, 2).toUpperCase()
                : 'ED'}
            </div>

            <div style={{ minWidth: 0, flex: 1 }}>
              <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
                {userState.activeUser ? userState.activeUser.name : 'Guest workspace'}
              </strong>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
                {userState.activeUser ? userState.activeUser.email : 'Sign in with email'}
              </span>
            </div>

            {userState.activeUser ? (
              <button
                type="button"
                className="profile-logout-btn"
                title="Sign out"
                onClick={e => {
                  e.stopPropagation();
                  handleUserLogout();
                }}
              >
                <LogOut size={15} />
              </button>
            ) : (
              <Settings2 size={17} />
            )}
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            EmuDesk <ChevronRight size={14} />{' '}
            <b>
              {activePage === 'overview' && 'Mirroring & Overview'}
              {activePage === 'devices' && 'Devices'}
              {activePage === 'apps' && 'App management'}
              {activePage === 'instances' && 'Virtual devices'}
              {activePage === 'controls' && 'Game controls'}
              {activePage === 'performance' && 'Performance'}
            </b>
          </div>

          <div className="top-actions">
            {updateInfo?.hasUpdate ? (
              <button
                type="button"
                className="primary-btn"
                style={{ height: 30, padding: '0 10px', fontSize: 10.5 }}
                disabled={updatingApp}
                onClick={handleInstallUpdate}
                title={`Download and install EmuDesk v${updateInfo.latestVersion}`}
              >
                <ArrowDownToLine size={14} />
                {updatingApp ? 'UpdatingÃ¢â‚¬Â¦' : `Update v${updateInfo.latestVersion}`}
              </button>
            ) : (
              <button
                type="button"
                className="secondary-btn"
                style={{ height: 30, padding: '0 10px', fontSize: 10 }}
                onClick={() => handleCheckUpdate(false)}
                title="Check for EmuDesk updates from GitHub"
              >
                {updateInfo?.currentVersion ? `v${updateInfo.currentVersion}` : 'Check update'}
              </button>
            )}

            <div className={`connection ${status.ready ? 'online' : ''}`}>
              <span />
              {status.ready ? 'ADB ready' : 'ADB setup needed'}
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

            <div className="avatar small">ED</div>
          </div>
        </header>

        <div className="content">
          <div className={activePage === 'overview' ? '' : 'page-hidden'}>
          <section className="welcome-row hero-banner-card">
            <div className="hero-banner-copy">
              <div className="eyebrow">
                {(() => {
                  const h = new Date().getHours();
                  const greet = h < 12 ? 'Good Morning' : h < 17 ? 'Good Afternoon' : 'Good Evening';
                  const who = userState.activeUser?.name || 'Player';
                  return `${greet}, ${who}`;
                })()}
              </div>

              <h1>
                Welcome to <span className="hero-gold">EmuDesk</span>
              </h1>

              <p>
                Connect your Android device, mirror its screen and configure
                keyboard and mouse controls for supported games.
              </p>

              <div className="hero-feature-pills">
                <span className="hero-pill">Ultra Fast</span>
                <span className="hero-pill">Low Latency</span>
                <span className="hero-pill">High Performance</span>
              </div>
            </div>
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

          <section className="quick-options-grid" aria-label="Workspace options">
            <button type="button" className="quick-option-card" onClick={() => setActivePage('devices')}>
              <span className="quick-option-icon chip-indigo"><Smartphone size={18} /></span>
              <span className="quick-option-text">
                <strong>Devices</strong>
                <span>Manage USB &amp; Wi-Fi ADB devices</span>
              </span>
              <ChevronRight size={15} className="quick-option-arrow" />
            </button>

            <button
              type="button"
              className="quick-option-card"
              onClick={() => document.getElementById('mirroring')?.scrollIntoView({ behavior: 'smooth' })}
            >
              <span className="quick-option-icon chip-cyan"><AppWindow size={18} /></span>
              <span className="quick-option-text">
                <strong>Screen Mirroring</strong>
                <span>Mirror phone &amp; boost audio</span>
              </span>
              <ChevronRight size={15} className="quick-option-arrow" />
            </button>

            <button type="button" className="quick-option-card" onClick={() => setActivePage('controls')}>
              <span className="quick-option-icon chip-pink"><Gamepad2 size={18} /></span>
              <span className="quick-option-text">
                <strong>Game Controls</strong>
                <span>Configure keymaps &amp; Free Look</span>
              </span>
              <ChevronRight size={15} className="quick-option-arrow" />
            </button>

            <button type="button" className="quick-option-card" onClick={() => setActivePage('apps')}>
              <span className="quick-option-icon chip-emerald"><Download size={18} /></span>
              <span className="quick-option-text">
                <strong>App Management</strong>
                <span>Install APKs &amp; launch apps</span>
              </span>
              <ChevronRight size={15} className="quick-option-arrow" />
            </button>
          </section>

          <section className="ux-action-row" aria-label="Quick actions and device status">
            <div className="ux-white-card">
              <div className="ux-card-title">
                <Activity size={16} className="ux-title-icon" />
                <strong>Quick Actions</strong>
              </div>
              <div className="ux-actions-grid">
                <button
                  type="button"
                  className="ux-action-tile primary"
                  onClick={() => {
                    if (mirroring) {
                      setMirroring(false);
                    } else if (selectedSerial || availableDevices[0]?.serial) {
                      if (!selectedSerial && availableDevices[0]?.serial) {
                        setSelectedSerial(availableDevices[0].serial);
                      }
                      setMirroring(true);
                      document.getElementById('mirroring')?.scrollIntoView({ behavior: 'smooth' });
                    } else {
                      refresh();
                      setNotice('Connect an Android device with USB debugging enabled first.');
                    }
                  }}
                >
                  {mirroring ? <Square size={18} /> : <Play size={18} />}
                  <span>{mirroring ? 'Stop Mirroring' : 'Start Mirroring'}</span>
                </button>

                <button type="button" className="ux-action-tile" onClick={() => setActivePage('controls')}>
                  <Gamepad2 size={18} />
                  <span>Game Controls</span>
                </button>

                <button
                  type="button"
                  className="ux-action-tile"
                  onClick={() => {
                    setActivePage('controls');
                    handleCreateProfile();
                  }}
                >
                  <Plus size={18} />
                  <span>Create Profile</span>
                </button>

                <button type="button" className="ux-action-tile" onClick={() => window.androidDesk.openSdkManager()}>
                  <FolderOpen size={18} />
                  <span>Open Tools</span>
                </button>
              </div>
            </div>

            <div className="ux-white-card">
              <div className="ux-card-title">
                <Smartphone size={16} className="ux-title-icon" />
                <strong>Device Status</strong>
              </div>
              <div className="ux-device-status-body">
                <div className="ux-device-icon">
                  <Smartphone size={22} />
                </div>
                <div className="ux-device-meta">
                  <strong>
                    {availableDevices[0]
                      ? `${getDeviceModel(availableDevices[0])} (${availableDevices[0].serial})`
                      : 'No Device Connected'}
                  </strong>
                  <span>
                    {availableDevices[0]
                      ? `${availableDevices.length} device(s) ready via ${getDeviceType(availableDevices[0])}`
                      : 'Connect your Android device via USB (ADB)'}
                  </span>
                </div>
                <button type="button" className="primary-btn ux-scan-btn" onClick={refresh} disabled={busy}>
                  <RefreshCw size={14} className={busy ? 'spin' : ''} />
                  {busy ? 'Scanning…' : 'Scan Devices'}
                </button>
              </div>
            </div>
          </section>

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

              <span>Mirroring status</span>
              <strong className="status-word">
                {mirroring ? (streamActive ? 'Live' : 'Connecting') : 'Ready'}
              </strong>
              <small>
                {mirroring
                  ? mirrorMode === 'stream'
                    ? `${streamMetrics.streamFps} FPS Ã‚Â· ${streamMetrics.renderHz} Hz`
                    : 'PNG fallback active'
                  : 'No active session'}
              </small>
            </div>

            <div className="stat-card">
              <div className="stat-icon green">
                <Wifi size={19} />
              </div>

              <span>Active session</span>
              <strong className="status-word">
                {mirroring && selectedSerial ? selectedSerial : 'None'}
              </strong>
              <small>
                {mirroring
                  ? keymapMode === 'play'
                    ? 'Game controls active'
                    : 'Mirroring active'
                  : 'Select a device below'}
              </small>
            </div>

            <div className="stat-card">
              <div className="stat-icon orange">
                <Gamepad2 size={19} />
              </div>

              <span>Control profiles</span>
              <strong>{keymapProfiles.length}</strong>
              <small>{activeProfile ? activeProfile.name : 'No active profile'}</small>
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
                    {scrcpyBusy ? 'StartingÃ¢â‚¬Â¦' : 'Open scrcpy'}
                  </button>
                ) : (
                  <button
                    className="secondary-btn"
                    disabled={scrcpyBusy}
                    onClick={handleStopScrcpy}
                    title="Close the scrcpy window without stopping the emulator"
                  >
                    <Square size={14} />
                    {scrcpyBusy ? 'StoppingÃ¢â‚¬Â¦' : 'Stop scrcpy'}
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

            <div
              ref={mirrorPanelRef}
              className={`mirror-panel ${largeMirror ? 'is-large' : ''} ${largeMirror && showLargeSetup ? 'has-setup-drawer' : ''}`}
            >
              <div className="mirror-toolbar">
                <span
                  className={`mirror-indicator ${mirroring ? 'active' : ''}`}
                />

                <strong>
                  {mirroring
                    ? mirrorMode === 'stream'
                      ? `Streaming (${streamMetrics.streamFps}/${mirrorFps} FPS Â· ${monitorHz} Hz monitor)`
                      : 'PNG Fallback active'
                    : 'Mirroring stopped'}
                </strong>

                <div className="km-mirror-bar">
                  <select
                    className="mirror-select"
                    style={{ height: 29, minWidth: 145, fontSize: 10 }}
                    value={activeProfile?.id || ''}
                    onChange={event => setActiveProfileId(event.target.value)}
                    title="Active game controls profile"
                  >
                    {keymapProfiles.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  <div className="km-mode-tabs">
                    <button
                      type="button"
                      className={`km-mode-btn ${keymapMode === 'off' ? 'active' : ''}`}
                      onClick={() => { setPlacementType(''); setKeymapMode('off'); }}
                    >
                      Off
                    </button>
                    <button
                      type="button"
                      className={`km-mode-btn ${keymapMode === 'edit' ? 'active' : ''}`}
                      onClick={() => setKeymapMode('edit')}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className={`km-mode-btn play ${keymapMode === 'play' ? 'active' : ''}`}
                      onClick={() => { setPlacementType(''); setKeymapMode('play'); }}
                    >
                      Play
                    </button>
                  </div>

                  <select
                    className="mirror-select"
                    style={{ height: 29, minWidth: 108, fontSize: 10 }}
                    value={mirrorMode}
                    onChange={event => setMirrorMode(event.target.value)}
                    title="Mirror transport mode"
                  >
                    <option value="stream">H.264 Stream</option>
                    <option value="png">PNG Fallback</option>
                  </select>

                  <select
                    className="mirror-select"
                    style={{ height: 29, minWidth: 92, fontSize: 10 }}
                    value={mirrorFps}
                    onChange={event => setMirrorFps(Number(event.target.value))}
                    title="Target Android streaming FPS (60 / 90 / 120 FPS)"
                  >
                    <option value={60}>60 FPS</option>
                    <option value={90}>90 FPS</option>
                    <option value={120}>120 FPS</option>
                  </select>

                  {mirrorMode === 'stream' && (
                    <select
                      className="mirror-select"
                      style={{ height: 29, minWidth: 88, fontSize: 10 }}
                      value={streamResolution}
                      onChange={event => setStreamResolution(Number(event.target.value))}
                      title="Stream resolution (independent from FPS)"
                    >
                      <option value={1280}>720p</option>
                      <option value={1920}>1080p</option>
                      <option value={2560}>1440p</option>
                      <option value={0}>Native</option>
                    </select>
                  )}

                  {mirrorMode === 'stream' && (
                    <button
                      type="button"
                      className="mirror-size-btn"
                      onClick={() => setShowPerfHud(v => !v)}
                      title="Toggle real-time Performance Monitoring HUD"
                    >
                      {showPerfHud ? 'Hide HUD' : 'Perf HUD'}
                    </button>
                  )}

                  {keymapMode !== 'off' && (
                    <div className="mirror-hud-sliders" title="Adjust HUD badge opacity and size">
                      <label className="mirror-hud-ctrl">
                        <span>HUD {Math.round(overlayOpacity * 100)}%</span>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={overlayOpacity}
                          onChange={event => setOverlayOpacity(Number(event.target.value))}
                        />
                      </label>
                      <label className="mirror-hud-ctrl">
                        <span>Size {Math.round(hudScale * 100)}%</span>
                        <input
                          type="range"
                          min="0.6"
                          max="1.5"
                          step="0.05"
                          value={hudScale}
                          onChange={event => setHudScale(Number(event.target.value))}
                        />
                      </label>
                    </div>
                  )}

                  {mirrorMode === 'stream' && (
                    <div className="mirror-hud-sliders" title="Mobile media/game audio on laptop (excludes call audio) + Sound Booster">
                      <button
                        type="button"
                        className="mirror-audio-btn"
                        onClick={() => {
                          audioEngineRef.current?.resume();
                          setAudioMuted(prev => !prev);
                        }}
                        title={audioMuted ? 'Unmute mobile audio' : 'Mute mobile audio'}
                      >
                        {audioMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                      </button>
                      <label className="mirror-hud-ctrl">
                        <span>Boost {Math.round(audioBoost * 100)}%</span>
                        <input
                          type="range"
                          min="1"
                          max="4"
                          step="0.1"
                          value={audioBoost}
                          onChange={event => {
                            audioEngineRef.current?.resume();
                            setAudioBoost(Number(event.target.value));
                          }}
                        />
                      </label>
                    </div>
                  )}

                  {(largeMirror || isFullscreen) && (
                    <button
                      type="button"
                      className={`mirror-size-btn ${showLargeSetup ? 'active' : ''}`}
                      onClick={() => setShowLargeSetup(prev => !prev)}
                      title="Open full Game Controls & Keymapping setup inside Large Screen"
                    >
                      <Settings2 size={13} />
                      {showLargeSetup ? 'Hide setup' : 'Setup'}
                    </button>
                  )}

                  <button
                    type="button"
                    className={`mirror-size-btn ${largeMirror ? 'active' : ''}`}
                    onClick={toggleLargeMirror}
                    title={
                      largeMirror
                        ? 'Exit large screen mirror view'
                        : 'Expand mirroring screen to fill the app window'
                    }
                  >
                    {largeMirror ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                    {largeMirror ? 'Exit large' : 'Large screen'}
                  </button>

                  <button
                    type="button"
                    className={`mirror-size-btn ${isFullscreen ? 'active' : ''}`}
                    onClick={toggleFullscreenMirror}
                    title={isFullscreen ? 'Exit fullscreen' : 'Enter monitor fullscreen for game mode'}
                  >
                    <Monitor size={13} />
                    {isFullscreen ? 'Exit full' : 'Fullscreen'}
                  </button>
                </div>

                <span className="mirror-device-name">
                  {selectedSerial || 'No device selected'}
                </span>
              </div>

              <div className="mirror-large-body">
                <div className="mirror-stage">
                {(mirrorMode === 'stream' && mirroring && selectedSerial) || frame ? (
                  <div
                    ref={mirrorWrapRef}
                    className="mirror-screen-wrap"
                    tabIndex={0}
                    onPointerDown={handleMirrorPointerDown}
                    onPointerMove={handleMirrorPointerMove}
                    onPointerUp={handleMirrorPointerUp}
                    onPointerCancel={handleMirrorPointerCancel}
                    onMouseDown={handleMirrorMouseDown}
                    onMouseUp={handleMirrorMouseUp}
                    onMouseMove={handleMirrorMouseMove}
                    onWheel={handleMirrorWheel}
                    onKeyDown={handleMirrorKeyDown}
                    onKeyUp={handleMirrorKeyUp}
                    onContextMenu={event => {
                      event.preventDefault();
                    }}
                  >
                    {mirrorMode === 'stream' ? (
                      <StreamCanvas
                        serial={selectedSerial}
                        active={mirroring && mirrorMode === 'stream'}
                        canvasRef={mirrorCanvasRef}
                        largeScreen={largeMirror}
                        onDimensions={dims => {
                          if (!deviceScreenSize) setDeviceScreenSize(dims);
                        }}
                        onMetrics={setStreamMetrics}
                        onError={msg => setMirrorError(msg)}
                      />
                    ) : (
                      <img
                        ref={mirrorImageRef}
                        className="mirror-screen"
                        src={frame}
                        alt="Interactive Android device screen"
                        draggable={false}
                        style={{
                          '--mirror-ar': deviceScreenSize?.width && deviceScreenSize?.height
                            ? String(deviceScreenSize.width / deviceScreenSize.height)
                            : String(16 / 9),
                          cursor:
                            keymapMode === 'edit'
                              ? (placementType ? 'copy' : 'default')
                              : mirroring
                                ? 'crosshair'
                                : 'default',
                          touchAction: 'none',
                          userSelect: 'none',
                          outline: 'none'
                        }}
                      />
                    )}

                    <MirrorKeymapOverlay
                      profile={activeProfile}
                      mode={keymapMode}
                      opacity={overlayOpacity}
                      hudScale={hudScale}
                      selectedControlId={selectedControlId}
                      activeIds={activeControlIds}
                      placementType={placementType}
                      onSelectControl={setSelectedControlId}
                      onMoveControl={handleMoveControl}
                      onPlaceControl={handleAddControl}
                    />
                  </div>
                ) : (
                  <div className="mirror-placeholder">
                    <div className="mirror-placeholder-icon">
                      <Smartphone size={38} />
                    </div>

                    <strong>
                      {mirrorError
                        ? 'Screen preview unavailable'
                        : 'Connect your Android device and select Start Mirroring'}
                    </strong>

                    <p>
                      {mirrorError ||
                        (selectedSerial
                          ? `Device ${selectedSerial} is ready. Select Start mirroring above to begin.`
                          : 'Connect your phone via USB Debugging or Wi-Fi ADB, then select it above.')}
                    </p>
                  </div>
                )}
                </div>

                {largeMirror && showLargeSetup && (
                  <aside className="mirror-setup-drawer" aria-label="Game controls setup">
                    <div className="mirror-setup-drawer-head">
                      <strong>Controls &amp; HUD setup</strong>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setShowLargeSetup(false)}
                        title="Close setup drawer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <GameControlsPanel
                      embedded
                      profiles={keymapProfiles}
                      activeProfile={activeProfile}
                      mode={keymapMode}
                      setMode={setKeymapMode}
                      overlayOpacity={overlayOpacity}
                      setOverlayOpacity={setOverlayOpacity}
                      hudScale={hudScale}
                      setHudScale={setHudScale}
                      legacyFallback={legacyFallback}
                      setLegacyFallback={setLegacyFallback}
                      selectedControlId={selectedControlId}
                      setSelectedControlId={setSelectedControlId}
                      placementType={placementType}
                      setPlacementType={setPlacementType}
                      aimLocked={aimLocked}
                      apps={apps}
                      onSelectProfile={id => {
                        setActiveProfileId(id);
                        setSelectedControlId('');
                      }}
                      onSaveProfile={handleSaveProfile}
                      onCreateProfile={handleCreateProfile}
                      onDuplicateProfile={handleDuplicateProfile}
                      onDeleteProfile={handleDeleteProfile}
                      onResetDefaults={handleResetDefaults}
                      onImportProfile={handleImportProfile}
                      onExportProfile={handleExportProfile}
                      onUpdateProfile={handleUpdateProfile}
                      onAddControl={handleAddControl}
                      onUpdateControl={handleUpdateControl}
                      onDeleteControl={handleDeleteControl}
                    />
                  </aside>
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
                    ? keymapMode === 'play'
                      ? aimLocked
                        ? 'FPS Mouse Aim LOCKED Ã‚Â· Press lock key or Esc to release mouse Ã‚Â· WASD/keys active'
                        : 'Play mode active Ã‚Â· Click screen to focus Ã‚Â· Use mapped keys or press aim lock key'
                      : keymapMode === 'edit'
                        ? 'Edit mode Ã‚Â· Drag mapped badges on screen or click a control below to configure'
                        : 'Click screen to focus Ã‚Â· Type to enter text Ã‚Â· Drag to swipe'
                    : 'Ready to connect'}
                </span>

                {mirroring && mirrorMode === 'stream' && showPerfHud && (
                <div className="perf-hud-strip" role="status" aria-label="Performance monitoring HUD">
                  <span>Actual FPS: <b>{streamMetrics.streamFps}</b> / {mirrorFps}</span>
                  <span>Monitor: <b>{monitorHz} Hz</b> (RAF {streamMetrics.renderHz} Hz)</span>
                  <span>Decode: <b>{streamMetrics.decodeMs} ms</b></span>
                  <span>Render: <b>{streamMetrics.renderMs} ms</b></span>
                  <span>Queue: <b>{streamMetrics.queueDepth}</b></span>
                  <span>Dropped: <b>{streamMetrics.droppedFrames}</b></span>
                  <span>Errors: <b>{streamMetrics.decoderErrors}</b></span>
                  <span>Latency: <b>{streamMetrics.latencyMs} ms</b></span>
                  <span>Decoder: <b>{streamMetrics.hwAccel}</b></span>
                  <span>Res: <b>{deviceScreenSize ? `${deviceScreenSize.width}Ã—${deviceScreenSize.height}` : 'â€”'}</b></span>
                  <span>Transport: <b>{transportStatus}</b></span>
                </div>
              )}

              {mirrorError && (
                  <span className="mirror-error">{mirrorError}</span>
                )}
              </div>
            </div>
          </section>
          </div>

          {/* GAME CONTROLS & KEYMAPPING */}
          <div className={activePage === 'controls' ? '' : 'page-hidden'}>
          <GameControlsPanel
            profiles={keymapProfiles}
            activeProfile={activeProfile}
            mode={keymapMode}
            setMode={setKeymapMode}
            overlayOpacity={overlayOpacity}
            setOverlayOpacity={setOverlayOpacity}
            hudScale={hudScale}
            setHudScale={setHudScale}
            legacyFallback={legacyFallback}
            setLegacyFallback={setLegacyFallback}
            selectedControlId={selectedControlId}
            setSelectedControlId={setSelectedControlId}
            placementType={placementType}
            setPlacementType={setPlacementType}
            aimLocked={aimLocked}
            apps={apps}
            onSelectProfile={id => {
              setActiveProfileId(id);
              setSelectedControlId('');
            }}
            onSaveProfile={handleSaveProfile}
            onCreateProfile={handleCreateProfile}
            onDuplicateProfile={handleDuplicateProfile}
            onDeleteProfile={handleDeleteProfile}
            onResetDefaults={handleResetDefaults}
            onImportProfile={handleImportProfile}
            onExportProfile={handleExportProfile}
            onUpdateProfile={handleUpdateProfile}
            onAddControl={handleAddControl}
            onUpdateControl={handleUpdateControl}
            onDeleteControl={handleDeleteControl}
            largeMirror={largeMirror}
            onToggleLargeMirror={() => {
              setActivePage('overview');
              toggleLargeMirror();
            }}
            onJumpToMirror={() => setActivePage('overview')}
          />
          </div>

          {/* PERFORMANCE & DIAGNOSTICS */}
          <div className={activePage === 'performance' ? '' : 'page-hidden'}>
          <PerformancePanel
            selectedSerial={selectedSerial}
            telemetry={telemetry}
            busy={telemetryBusy}
            error={telemetryError}
            emulatorProfile={emulatorProfile}
            setEmulatorProfile={setEmulatorProfile}
            onRefresh={() => handleSampleTelemetry(selectedSerial)}
          />
          </div>

          {/* VIRTUAL DEVICES */}
          <div className={activePage === 'instances' ? '' : 'page-hidden'}>
          <section className="section" id="instances">
            <div className="section-heading">
              <div>
                <h2>Virtual devices</h2>
                <p>Your configured Android Virtual Devices (launch profile: {emulatorProfile})</p>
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
                  className="primary-btn"
                  disabled={!status.ready}
                  onClick={() => setShowCreateAvd(prev => !prev)}
                >
                  <Plus size={15} />
                  {showCreateAvd ? 'Cancel' : 'Create AVD'}
                </button>

                <button
                  className="secondary-btn"
                  onClick={() => window.androidDesk.openSdkManager()}
                >
                  <Settings2 size={15} />
                  SDK tools
                </button>
              </div>
            </div>

            {showCreateAvd && (
              <form className="avd-creator" onSubmit={handleCreateAvd}>
                <input
                  className="km-input"
                  value={newAvdName}
                  onChange={event => setNewAvdName(event.target.value)}
                  placeholder="AVD name (e.g. Gaming_API_37)"
                  pattern="[A-Za-z0-9_.-]{1,80}"
                  required
                  style={{ width: 220 }}
                />
                <select
                  className="mirror-select"
                  style={{ height: 34, minWidth: 260 }}
                  value={newAvdImage}
                  onChange={event => setNewAvdImage(event.target.value)}
                  required
                >
                  {systemImages.length ? (
                    systemImages.map(img => (
                      <option key={img.packageName} value={img.packageName}>
                        {img.api} Ã‚Â· {img.tag} ({img.abi})
                      </option>
                    ))
                  ) : (
                    <option value="">No system images installed in SDK</option>
                  )}
                </select>
                <select
                  className="mirror-select"
                  style={{ height: 34, minWidth: 140 }}
                  value={newAvdDevice}
                  onChange={event => setNewAvdDevice(event.target.value)}
                >
                  <option value="pixel_7">Pixel 7</option>
                  <option value="pixel_8">Pixel 8</option>
                  <option value="medium_phone">Medium Phone</option>
                  <option value="pixel_tablet">Pixel Tablet</option>
                </select>
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={avdBusy || !systemImages.length}
                >
                  {avdBusy ? 'CreatingÃ¢â‚¬Â¦' : 'Create AVD'}
                </button>
              </form>
            )}

            <div className="device-list">
              {filteredAvds.length ? (
                filteredAvds.map(name => (
                  <div className="avd-row" key={name}>
                    <div className="phone-icon">
                      <Smartphone size={22} />
                    </div>

                    <div className="device-info">
                      <strong>{name}</strong>
                      <span>Android Virtual Device Ã‚Â· Local profile</span>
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
                          () => window.androidDesk.startEmulator(name, emulatorProfile),
                          `Starting ${name} (${emulatorProfile})Ã¢â‚¬Â¦`
                        )
                      }
                    >
                      <Play size={14} fill="currentColor" />
                      Launch
                    </button>

                    <button
                      className="secondary-btn"
                      style={{ height: 31, padding: '0 10px' }}
                      disabled={avdBusy}
                      onClick={() => handleDeleteAvd(name)}
                      title={`Delete ${name}`}
                    >
                      <X size={13} />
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
          </div>

          {/* CONNECTED DEVICES */}
          <div className={activePage === 'devices' ? '' : 'page-hidden'}>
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

            {deviceInfoError && (
              <div className="notice" role="alert">
                <AlertCircle size={16} />
                <span>{deviceInfoError}</span>
                <button onClick={() => setDeviceInfoError('')} title="Dismiss">
                  <X size={15} />
                </button>
              </div>
            )}

            {deviceInfo && (
              <div
                id="device-info-panel"
                style={{
                  marginBottom: 18,
                  padding: 20,
                  background: '#111827',
                  border: '1px solid #1e293b',
                  borderRadius: 14,
                  boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35)'
                }}
              >
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  marginBottom: 16
                }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 17, color: '#f1f5f9' }}>Device information</h3>
                    <p style={{ margin: '5px 0 0', color: '#94a3b8', fontSize: 12 }}>
                      Technical details reported by Android Debug Bridge
                    </p>
                  </div>
                  <button
                    className="icon-btn"
                    title="Close device information"
                    onClick={() => setDeviceInfo(null)}
                  >
                    <X size={16} />
                  </button>
                </div>

                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: 12
                }}>
                  {[
                    ['Manufacturer', deviceInfo.manufacturer],
                    ['Brand', deviceInfo.brand],
                    ['Model', deviceInfo.model],
                    ['Android version', deviceInfo.androidVersion],
                    ['API level', deviceInfo.apiLevel],
                    ['Build ID', deviceInfo.buildId],
                    ['Serial number', deviceInfo.serial],
                    ['Connection', deviceInfo.connectionType],
                    ['Screen resolution', deviceInfo.resolution],
                    ['Screen density', deviceInfo.density],
                    ['Battery level', deviceInfo.batteryLevel],
                    ['Battery status', deviceInfo.batteryStatus],
                    ['Battery temperature', deviceInfo.batteryTemperature]
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      style={{
                        padding: '11px 12px',
                        background: '#0f172a',
                        border: '1px solid #1e293b',
                        borderRadius: 9,
                        minWidth: 0
                      }}
                    >
                      <div style={{
                        color: '#94a3b8',
                        fontSize: 11,
                        marginBottom: 5,
                        textTransform: 'uppercase',
                        letterSpacing: '.04em'
                      }}>
                        {label}
                      </div>
                      <div style={{
                        color: '#f1f5f9',
                        fontSize: 13,
                        fontWeight: 600,
                        overflowWrap: 'anywhere'
                      }}>
                        {value || 'Not reported'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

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
                              title="View device information"
                              disabled={device.state !== 'device' || deviceInfoBusy}
                              onClick={() => handleDeviceInfo(device.serial)}
                            >
                              <Activity size={16} />
                            </button>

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
          </div>

          {/* APP MANAGEMENT */}
          <div className={activePage === 'apps' ? '' : 'page-hidden'}>
          <section className="section" id="app-management">
            <div className="section-heading">
              <div>
                <h2>App management</h2>
                <p>View, launch, install and uninstall user-installed apps</p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="secondary-btn"
                  disabled={!selectedSerial || appsBusy}
                  onClick={() => handleLoadApps(selectedSerial)}
                >
                  <RefreshCw size={15} />
                  {appsBusy ? 'LoadingÃ¢â‚¬Â¦' : 'Refresh apps'}
                </button>
                <button
                  className="primary-btn"
                  disabled={!selectedSerial}
                  onClick={() => action(
                    () => window.androidDesk.installApk(selectedSerial),
                    'APK installation completed.'
                  )}
                >
                  <Plus size={15} />
                  Install APK
                </button>
                <button className="secondary-btn" disabled={!selectedSerial} onClick={() => action(() => window.androidDesk.pushFile(selectedSerial), 'File sent to Android Downloads.')}>
                  <ArrowDownToLine size={15} /> Send file
                </button>
                <button className="secondary-btn" disabled={!selectedSerial} onClick={() => action(() => window.androidDesk.pullFile(selectedSerial), 'File received from Android.')}>
                  <FolderOpen size={15} /> Receive file
                </button>
                <button className="secondary-btn" disabled={!selectedSerial} onClick={() => { if (window.confirm('Reboot the selected Android device?')) action(() => window.androidDesk.rebootDevice(selectedSerial), 'Reboot requested.'); }}>
                  <RefreshCw size={15} /> Reboot
                </button>
                <button className="secondary-btn" disabled={!selectedSerial} onClick={() => { if (window.confirm('Shut down the selected Android device?')) action(() => window.androidDesk.shutdownDevice(selectedSerial), 'Shutdown requested.'); }}>
                  <Square size={15} /> Shutdown
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
              <label style={{ fontSize: 13, color: '#94a3b8' }}>Target device</label>
              <select
                value={selectedSerial}
                onChange={event => {
                  setSelectedSerial(event.target.value);
                  setApps([]);
                  setAppsSerial('');
                  setAppsError('');
                }}
                style={{ minWidth: 220, padding: '9px 12px', border: '1px solid #283548', borderRadius: 9, background: '#172133', color: '#e2e8f0' }}
              >
                <option value="">Select connected device</option>
                {availableDevices.map(device => (
                  <option key={device.serial} value={device.serial}>
                    {getDeviceModel(device)} Ã¢â‚¬â€ {device.serial}
                  </option>
                ))}
              </select>
              <input
                value={appsQuery}
                onChange={event => setAppsQuery(event.target.value)}
                placeholder="Search app or package nameÃ¢â‚¬Â¦"
                style={{ flex: 1, minWidth: 200, maxWidth: 360, padding: '9px 12px', border: '1px solid #dce3ed', borderRadius: 9 }}
              />
            </div>

            {appsError && (
              <div className="notice" role="alert" style={{ marginBottom: 14 }}>
                <AlertCircle size={16} />
                <span>{appsError}</span>
                <button onClick={() => setAppsError('')} title="Dismiss"><X size={15} /></button>
              </div>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>APP / PACKAGE</th><th>PACKAGE IDENTIFIER</th><th>ACTIONS</th></tr>
                </thead>
                <tbody>
                  {filteredApps.length ? filteredApps.map(app => (
                    <tr key={app.packageName}>
                      <td>
                        <div className="table-device"><AppWindow size={17} /><strong>{app.name}</strong></div>
                      </td>
                      <td className="mono">{app.packageName}</td>
                      <td>
                        <div className="row-actions">
                          <button title="Launch app" disabled={!!appActionBusy} onClick={() => handleLaunchApp(app.packageName)}>
                            {appActionBusy === app.packageName ? <RefreshCw size={15} /> : <Play size={15} />}
                          </button>
                          <button title="Uninstall app" disabled={!!appActionBusy} onClick={() => handleUninstallApp(app.packageName)}>
                            <X size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan="3">
                      <div className="table-empty">
                        {appsBusy ? 'Loading installed appsÃ¢â‚¬Â¦' : appsSerial ? 'No matching user-installed apps. System apps are not included.' : 'Select a connected device, then click Refresh apps.'}
                      </div>
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <p style={{ marginTop: 10, color: '#778399', fontSize: 12 }}>
              This list shows user-installed apps only. Uninstall requires confirmation and removes the selected app from the chosen device.
            </p>
          </section>
          </div>

          {/* ACTIVITY LOG */}
          <div className={activePage === 'overview' ? '' : 'page-hidden'}>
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
            EMUDESK

            <span>
              Independent community project Ã‚Â· Not affiliated with Google or BlueStacks
            </span>

            <span>v0.2.22</span>
          </footer>
          </div>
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







