
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, AlertCircle, AppWindow, ArrowDownToLine, ChevronRight,
  CircleHelp, Cpu, Crown, Download, FolderOpen, Gamepad2, HardDrive, Info, LayoutGrid,
  Layers3, LogOut, Maximize2, Minimize2, Monitor, Moon, Play, Plus, RefreshCw, Search, Settings2,
  Smartphone, Square, Sun, Terminal, Volume2, VolumeX, Wifi, X, Zap
} from 'lucide-react';
import './styles.css';
import './dark-theme.css';
import LoginPage from './components/LoginPage.jsx';
import UpgradePage from './components/UpgradePage.jsx';
import MirrorKeymapOverlay from './components/MirrorKeymapOverlay.jsx';
import GameControlsPanel from './components/GameControlsPanel.jsx';
import PerformancePanel from './components/PerformancePanel.jsx';
import AndroidSdkCenterPanel from './components/AndroidSdkCenterPanel.jsx';
import BuiltInEmulatorPanel from './components/BuiltInEmulatorPanel.jsx';
import StreamCanvas from './components/StreamCanvas.jsx';
import VirtualAndroidPage from './virtual/VirtualAndroidPage.jsx';
import AdContainer from './components/monetization/AdContainer.jsx';
import SponsorBanner from './components/monetization/SponsorBanner.jsx';
import MonetizationSettingsPanel from './components/monetization/MonetizationSettingsPanel.jsx';
import { useAuth } from './hooks/useAuth.js';
import { AD_PLACEMENTS } from './services/monetization/ad-config.js';
import { loadMonetizationPrefs, saveMonetizationPrefs } from './services/monetization/feature-flags.js';
import {
  getStreamBitRateForResolution,
  loadSuperFastPref,
  resolvePremiumFeatures,
  saveSuperFastPref,
} from './services/premium/premium-config.js';
import { StreamAudioEngine } from './audio/StreamAudioEngine.js';
import { createBlankProfile, createControl } from './keymap/presets.js';
import { ANDROID_KEYCODE_MAP, getAndroidMetaState } from './keymap/androidKeycodes.js';
import { KeymapRuntime } from './keymap/runtime.js';

// Browser UI preview shim (only active outside Electron when preload is absent)
if (typeof window !== 'undefined' && !window.androidDesk) {
  const createPreviewBridge = () => new Proxy({}, {
    get(_t, prop) {
      const name = String(prop);
      if (name.startsWith('on')) return () => () => {};
      if (name === 'userGetState') {
        return async () => ({
          activeUser: { name: 'EmuDesk', email: 'preview@emudesk.local', initials: 'ED' },
          accounts: []
        });
      }
      if (name === 'keymapListProfiles') return async () => ({ profiles: [] });
      if (name === 'getStatus') return async () => ({ ready: true, avds: [], devices: [], message: 'Browser UI Preview' });
      if (name === 'virtualListInstances' || name === 'virtualListAvds') return async () => ({ ok: true, instances: [], avds: [] });
      if (name === 'sdkGetStatus') return async () => ({ ok: true, ready: true, status: 'ready', components: [] });
      if (name === 'displayGetState' || name === 'gpuGetState') return async () => ({ ok: true });
      return async () => ({
        ok: true,
        ready: true,
        avds: [],
        devices: [],
        profiles: [],
        instances: [],
        logs: [],
        apps: [],
        components: [],
        message: 'Browser UI Preview'
      });
    }
  });
  window.androidDesk = createPreviewBridge();
  if (!window.desk) window.desk = window.androidDesk;
}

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
  const [mirroringDevices, setMirroringDevices] = useState({});
  const [virtualMirrorInstances, setVirtualMirrorInstances] = useState([]);
  const [virtualBootBusy, setVirtualBootBusy] = useState(false);
  const mirroring = Boolean(selectedSerial && mirroringDevices[selectedSerial]);
  const isVirtualSelected = selectedSerial.startsWith('virtual:');
  const selectedVirtualId = isVirtualSelected ? selectedSerial.slice(8) : '';
  const selectedVirtualInstance =
    virtualMirrorInstances.find(v => v.id === selectedVirtualId) || null;
  const activeAdbSerial = isVirtualSelected
    ? (selectedVirtualInstance?.adbSerial || '')
    : selectedSerial;
  const setMirroring = useCallback(
    val => {
      if (!selectedSerial) return;
      setMirroringDevices(prev => ({
        ...prev,
        [selectedSerial]: typeof val === 'function' ? val(Boolean(prev[selectedSerial])) : Boolean(val)
      }));
    },
    [selectedSerial]
  );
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
  const [showConnectNote, setShowConnectNote] = useState(true);
  const [monetizationPrefs, setMonetizationPrefs] = useState(() => loadMonetizationPrefs());
  const updateMonetizationPrefs = useCallback(next => {
    setMonetizationPrefs(saveMonetizationPrefs(next));
  }, []);
  const [themeMode, setThemeMode] = useState(() => {
    try {
      const saved = localStorage.getItem('desk.themeMode');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    try { localStorage.setItem('desk.themeMode', themeMode); } catch { /* ignore */ }
  }, [themeMode]);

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
  const [mirrorFps, setMirrorFps] = useState(144); // 60, 90, 120, 144, 164
  const [streamResolution, setStreamResolution] = useState(1280); // 720, 1280, 1920, 0
  const [streamActive, setStreamActive] = useState(false);
  const [deviceOrientationMode, setDeviceOrientationMode] = useState('auto');
  const [phoneAutoRotate, setPhoneAutoRotate] = useState(true);
  const [internetOnline, setInternetOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [activeDeviceTarget, setActiveDeviceTarget] = useState('PHYSICAL_USB_ANDROID');
  const [streamMetrics, setStreamMetrics] = useState({ streamFps: 0, renderHz: 0 });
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

  // WHOLE-APP 2-HOUR SESSION TIMER
  const [appTimer, setAppTimer] = useState(null);

  useEffect(() => {
    let active = true;
    window.androidDesk?.getAppTimer?.()
      .then(st => {
        if (active && st && typeof st.remainingSeconds === 'number') setAppTimer(st);
      })
      .catch(() => {});

    const unsubTick = window.androidDesk?.onAppTimerTick?.(st => {
      if (active && st && typeof st.remainingSeconds === 'number') setAppTimer(st);
    });
    const unsubExp = window.androidDesk?.onAppTimerExpired?.(st => {
      if (active) setAppTimer(st ? { ...st, expired: true, remainingSeconds: 0 } : { limitSeconds: 7200, elapsedSeconds: 7200, remainingSeconds: 0, expired: true });
    });
    return () => {
      active = false;
      unsubTick?.();
      unsubExp?.();
    };
  }, []);

  const formatTimer = secs => {
    const s = Math.max(0, Math.floor(Number(secs) || 0));
    const hrs = String(Math.floor(s / 3600)).padStart(2, '0');
    const mins = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const rem = String(s % 60).padStart(2, '0');
    return `${hrs}:${mins}:${rem}`;
  };

  // SUPABASE AUTHENTICATION (SINGLE SOURCE OF TRUTH)
  const auth = useAuth();
  const [superFastEnabled, setSuperFastEnabled] = useState(() => loadSuperFastPref());
  const handleToggleSuperFast = useCallback(next => {
    setSuperFastEnabled(saveSuperFastPref(next));
  }, []);
  const premiumFeatures = resolvePremiumFeatures(auth.entitlement, superFastEnabled);
  const isPremium = premiumFeatures.isPremium;
  const superFastActive = premiumFeatures.superFastActive;
  const effectiveAdsEnabled = !premiumFeatures.adsless && monetizationPrefs.adsEnabled;
  const prevPremiumRef = useRef(isPremium);

  useEffect(() => {
    if (!prevPremiumRef.current && isPremium) {
      setNotice('Payment detected! EmuDesk Premium (Adsless, 6-hour limit, Super Fast) is now active.');
    }
    prevPremiumRef.current = isPremium;
  }, [isPremium]);

  useEffect(() => {
    window.androidDesk?.setAppTimerLimit?.(premiumFeatures.sessionLimitSeconds)
      .then(st => {
        if (st && typeof st.remainingSeconds === 'number') setAppTimer(st);
      })
      .catch(() => {});
  }, [premiumFeatures.sessionLimitSeconds]);

  const [legacyAccounts, setLegacyAccounts] = useState([]);
  const [showLogin, setShowLogin] = useState(false);

  // BUILT-IN ANDROID SDK CENTER
  const [sdkStatus, setSdkStatus] = useState(null);
  const [emulatorCompat, setEmulatorCompat] = useState(null);
  const [sdkBusy, setSdkBusy] = useState(false);
  const [sdkError, setSdkError] = useState('');
  const [sdkProgressLogs, setSdkProgressLogs] = useState([]);

  const inFlight = useRef(false);
  const mirrorPanelRef = useRef(null);
  const audioEngineRef = useRef(null);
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

  // Load legacy local accounts purely as a non-authoritative migration hint (never deleted or used for auth)
  useEffect(() => {
    let active = true;
    const loadLegacyHint = async () => {
      try {
        if (window.androidDesk?.userGetState) {
          const state = await window.androidDesk.userGetState();
          if (active && Array.isArray(state?.accounts)) {
            setLegacyAccounts(state.accounts.map(a => ({ email: a.email, name: a.name, data: a.data })));
          }
        }
      } catch {
        // ignore
      }
    };
    loadLegacyHint();
    return () => { active = false; };
  }, []);

  // Show login/recovery screen when unauthenticated on startup or when PASSWORD_RECOVERY triggers
  useEffect(() => {
    if (!auth.authLoaded) return;
    if (auth.passwordRecoveryMode) {
      setShowLogin(true);
      return;
    }
    if (auth.userId) {
      setShowLogin(false);
      // Recover non-sensitive local preferences if a matching legacy record exists (strictly post-verification)
      const userEmail = String(auth.user?.email || '').toLowerCase();
      const legacy = legacyAccounts.find(a => String(a.email || '').toLowerCase() === userEmail);
      if (legacy) applyUserPreferences(legacy);
    } else if (auth.configured) {
      setShowLogin(true);
    }
  }, [auth.authLoaded, auth.userId, auth.user?.email, auth.passwordRecoveryMode, auth.configured, legacyAccounts, applyUserPreferences]);

  const handleUserLogout = useCallback(async () => {
    await auth.logout();
    setShowLogin(true);
  }, [auth]);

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
      requestAnimationFrame(() => mirrorWrapRef.current?.focus({ preventScroll: true }));
    };
    const onOnline = () => setInternetOnline(true);
    const onOffline = () => setInternetOnline(false);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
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
      const [result, vListRes] = await Promise.all([
        window.androidDesk.refresh(),
        window.androidDesk.virtual?.list?.().catch(() => null)
      ]);
      setStatus(result);
      if (result?.sdkStatus) {
        setSdkStatus(result.sdkStatus);
      }
      const managedVirt = (vListRes?.instances || []).filter(i => i.source === 'managed');
      setVirtualMirrorInstances(managedVirt);

      if (!selectedSerial) {
        const available = result.devices?.find(
          device => device.state === 'device'
        );

        if (available) {
          setSelectedSerial(available.serial);
        } else if (managedVirt.length) {
          setSelectedSerial(`virtual:${managedVirt[0].id}`);
        }
      }
    } catch (error) {
      setNotice(error.message || 'Unable to refresh devices.');
    } finally {
      setBusy(false);
    }
  }, [selectedSerial]);

  const refreshSdkStatus = useCallback(async (verifyChecksums = false) => {
    setSdkBusy(true);
    setSdkError('');
    try {
      const [result, compat] = await Promise.all([
        verifyChecksums
          ? window.androidDesk.verifySdkIntegrity?.()
          : window.androidDesk.getSdkStatus?.(false),
        window.androidDesk.getEmulatorCompatibility?.().catch(() => null)
      ]);
      if (result) setSdkStatus(result);
      if (compat) setEmulatorCompat(compat);
    } catch (error) {
      setSdkError(error?.message || 'Unable to inspect built-in Android SDK.');
    } finally {
      setSdkBusy(false);
    }
  }, []);

  const handleRestartAdb = useCallback(async () => {
    setSdkBusy(true);
    setSdkError('');
    try {
      const refreshed = await window.androidDesk.restartAdb?.();
      if (refreshed) {
        setStatus(refreshed);
        if (refreshed.sdkStatus) setSdkStatus(refreshed.sdkStatus);
      }
      setNotice('Built-in ADB server restarted cleanly.');
    } catch (error) {
      setSdkError(error?.message || 'Unable to restart ADB server.');
    } finally {
      setSdkBusy(false);
    }
  }, []);

  const handleRepairSdk = useCallback(async () => {
    setSdkBusy(true);
    setSdkError('');
    try {
      const result = await window.androidDesk.repairSdk?.();
      if (result) setSdkStatus(result);
      await refresh();
      setNotice('Built-in Android SDK verified and repaired.');
    } catch (error) {
      setSdkError(error?.message || 'Failed to repair built-in Android SDK.');
    } finally {
      setSdkBusy(false);
    }
  }, [refresh]);

  const handleInstallOptionalSdk = useCallback(async options => {
    setSdkBusy(true);
    setSdkError('');
    setSdkProgressLogs([]);
    try {
      const result = await window.androidDesk.installOptionalSdk?.(options);
      if (result) setSdkStatus(result);
      await refresh();
      const imgs = await window.androidDesk.listSystemImages?.();
      if (imgs?.images) setSystemImages(imgs.images);
      setNotice('Optional Android SDK components installed.');
    } catch (error) {
      setSdkError(error?.message || 'Failed to install optional SDK components.');
    } finally {
      setSdkBusy(false);
    }
  }, [refresh]);

  const initialSyncDoneRef = useRef(false);

  useEffect(() => {
    if (showConnectNote || initialSyncDoneRef.current) return undefined;
    initialSyncDoneRef.current = true;

    const startRefreshTimer = setTimeout(() => {
      refresh();
    }, 60);

    const secondaryTimer = setTimeout(() => {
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
    }, 600);

    return () => {
      clearTimeout(startRefreshTimer);
      clearTimeout(secondaryTimer);
    };
  }, [showConnectNote, refresh]);

  useEffect(() => {
    const unsubscribe = window.androidDesk.onLog(entry => {
      setLogs(previous => [entry, ...previous].slice(0, 30));
    });
    const unsubscribeSdk = window.androidDesk.onSdkProgress?.(entry => {
      setSdkProgressLogs(previous => [entry, ...previous].slice(0, 40));
    });

    return () => {
      unsubscribe?.();
      unsubscribeSdk?.();
    };
  }, [refresh]);

  const activeProfile = keymapProfiles.find(p => p.id === activeProfileId) || keymapProfiles[0] || null;

  keymapStateRef.current = {
    serial: selectedSerial,
    isVirtual: isVirtualSelected,
    virtualId: selectedVirtualId,
    virtualInstance: selectedVirtualInstance,
    profile: activeProfile,
    legacyFallback,
    mode: keymapMode,
    activePage,
    mirroring,
    mirrorMode
  };

  deviceScreenSizeRef.current = deviceScreenSize;

  useEffect(() => {
    const scaleToVirtual = (x, y, w, h) => {
      const inst = keymapStateRef.current.virtualInstance;
      const vw = inst?.width || w || 1080;
      const vh = inst?.height || h || 2400;
      const sw = w || vw;
      const sh = h || vh;
      return {
        x: Math.max(0, Math.min(vw - 1, Math.round((x / sw) * vw))),
        y: Math.max(0, Math.min(vh - 1, Math.round((y / sh) * vh)))
      };
    };

    const routedApi = {
      keymapTouchDown: (serial, x, y, legacyFallback = false, pointerId = 0, w, h) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          const pt = scaleToVirtual(x, y, w, h);
          return window.androidDesk.virtual?.touchDown(vid, pointerId, pt.x, pt.y);
        }
        return window.androidDesk.keymapTouchDown(serial, x, y, legacyFallback, pointerId, w, h);
      },
      keymapTouchMove: (serial, x, y, legacyFallback = false, pointerId = 0, w, h) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          const pt = scaleToVirtual(x, y, w, h);
          return window.androidDesk.virtual?.touchMove(vid, pointerId, pt.x, pt.y);
        }
        return window.androidDesk.keymapTouchMove(serial, x, y, legacyFallback, pointerId, w, h);
      },
      keymapTouchUp: (serial, x, y, legacyFallback = false, pointerId = 0, w, h) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          const pt = scaleToVirtual(x, y, w, h);
          return window.androidDesk.virtual?.touchUp(vid, pointerId, pt.x, pt.y);
        }
        return window.androidDesk.keymapTouchUp(serial, x, y, legacyFallback, pointerId, w, h);
      },
      keymapTap: (serial, x, y, pointerId = 9, w, h) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          const pt = scaleToVirtual(x, y, w, h);
          return window.androidDesk.virtual?.touchTap(vid, pointerId, pt.x, pt.y);
        }
        return window.androidDesk.keymapTap(serial, x, y, pointerId, w, h);
      },
      keymapSwipe: (serial, x1, y1, x2, y2, duration = 220, w, h) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          const canvas = mirrorCanvasRef.current;
          const p1 = scaleToVirtual(x1, y1, w || canvas?.width, h || canvas?.height);
          const p2 = scaleToVirtual(x2, y2, w || canvas?.width, h || canvas?.height);
          return window.androidDesk.virtual?.touchSwipe(vid, p1.x, p1.y, p2.x, p2.y, duration);
        }
        return window.androidDesk.keymapSwipe(serial, x1, y1, x2, y2, duration, w, h);
      },
      mirrorTouch: (serial, action, pointerId, x, y, w, h) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          const pt = scaleToVirtual(x, y, w, h);
          const virt = window.androidDesk.virtual;
          if (!virt) return Promise.resolve({ ok: false });
          if (action === 0) return virt.touchDown(vid, pointerId, pt.x, pt.y);
          if (action === 2) return virt.touchMove(vid, pointerId, pt.x, pt.y);
          return virt.touchUp(vid, pointerId, pt.x, pt.y);
        }
        return window.androidDesk.mirrorTouch?.(serial, action, pointerId, x, y, w, h);
      },
      mirrorTap: (serial, x, y, w, h) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          const pt = scaleToVirtual(x, y, w, h);
          return window.androidDesk.virtual?.touchTap(vid, 0, pt.x, pt.y);
        }
        return window.androidDesk.mirrorTap(serial, x, y, w, h);
      },
      mirrorSwipe: (serial, x1, y1, x2, y2, duration) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          const canvas = mirrorCanvasRef.current;
          const p1 = scaleToVirtual(x1, y1, canvas?.width, canvas?.height);
          const p2 = scaleToVirtual(x2, y2, canvas?.width, canvas?.height);
          return window.androidDesk.virtual?.touchSwipe(vid, p1.x, p1.y, p2.x, p2.y, duration);
        }
        return window.androidDesk.mirrorSwipe(serial, x1, y1, x2, y2, duration);
      },
      mirrorKeyEvent: (serial, action, keycode, repeat, meta) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          return window.androidDesk.virtual?.keyEvent(vid, action === 1 ? 'keyup' : 'keydown', keycode, '');
        }
        return window.androidDesk.mirrorKeyEvent?.(serial, action, keycode, repeat, meta);
      },
      mirrorText: (serial, text) => {
        if (String(serial).startsWith('virtual:')) {
          const vid = String(serial).slice(8);
          return window.androidDesk.virtual?.keyText(vid, text);
        }
        return window.androidDesk.mirrorText(serial, text);
      }
    };

    const runtime = new KeymapRuntime({
      api: routedApi,
      getSerial: () => keymapStateRef.current.serial,
      getScreenSize: () => {
        const canvas = mirrorCanvasRef.current;
        if (canvas?.width && canvas?.height) {
          return { width: canvas.width, height: canvas.height };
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

    const onPointerLockChange = () => {
      if (keymapStateRef.current.activePage === 'overview') {
        runtime.handlePointerLockChange();
      }
    };
    const onBlur = () => runtime.releaseAll();
    const onWindowMouseUp = event => {
      if (keymapStateRef.current.activePage === 'overview' && keymapStateRef.current.mode === 'play') {
        runtime.handleMouseUp(event);
      }
    };
    const onWindowKeyDown = event => {
      const st = keymapStateRef.current;
      if (st.activePage !== 'overview' || st.mode !== 'play' || !st.mirroring || !st.serial) return;
      if (mirrorWrapRef.current?.contains(event.target)) return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      runtime.handleKeyDown(event);
    };
    const onWindowKeyUp = event => {
      if (keymapStateRef.current.activePage === 'overview' && keymapStateRef.current.mode === 'play') {
        runtime.handleKeyUp(event);
      }
    };
    const onWindowMouseMove = event => {
      if (
        keymapStateRef.current.activePage === 'overview' &&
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
    if (activePage !== 'overview' || keymapMode !== 'play' || !mirroring || !selectedSerial) {
      keymapRuntimeRef.current?.releaseAll();
    } else {
      requestAnimationFrame(() => mirrorWrapRef.current?.focus({ preventScroll: true }));
    }
  }, [activePage, keymapMode, mirroring, selectedSerial]);

  // ==========================================
  // LIVE SCREEN MIRRORING (H.264 STREAM ONLY)
  // ==========================================

  const mirroringDevicesRef = useRef({});
  mirroringDevicesRef.current = mirroringDevices;

  useEffect(() => {
    if (!mirroring || !selectedSerial) {
      setStreamActive(false);
      setStreamMetrics({ streamFps: 0, renderHz: 0, renderMs: 0, droppedFrames: 0 });
      return;
    }

    let active = true;
    const isVirt = selectedSerial.startsWith('virtual:');
    const virtId = isVirt ? selectedSerial.slice(8) : '';
    setMirrorError('');

    const audioEngine = new StreamAudioEngine();
    audioEngine.setMuted(audioMuted);
    audioEngine.setBoost(audioBoost);
    audioEngineRef.current = audioEngine;

    const unsubClosed = isVirt
      ? window.androidDesk.virtual?.onH264Status?.(st => {
          if (active && st?.instanceId === virtId && st?.error) {
            setMirrorError(`Virtual H.264: ${st.error}`);
          }
        })
      : window.androidDesk.onStreamClosed?.(payload => {
          if (active && payload?.serial === selectedSerial) {
            setStreamActive(false);
            setMirrorError(`Stream ended (${payload.reason || 'closed'}).`);
          }
        });

    const unsubAudio = isVirt
      ? window.androidDesk.virtual?.onAudioPacket?.(packet => {
          if (active && packet?.instanceId === virtId) {
            audioEngine.pushPcm(packet.data);
          }
        })
      : window.androidDesk.onAudioPacket?.(packet => {
          if (active && packet?.serial === selectedSerial) {
            audioEngine.pushPcm(packet.data);
          }
        });

    const startTimer = setTimeout(async () => {
      if (!active) return;
      const effectiveFps = superFastActive
        ? Math.max(mirrorFps, premiumFeatures.streamProfile.minFps)
        : mirrorFps;
      const streamBitRate = getStreamBitRateForResolution(streamResolution, premiumFeatures);

      if (isVirt) {
        const virt = window.androidDesk.virtual;
        if (!virt) {
          setStreamActive(false);
          setMirrorError('Virtual Android IPC bridge unavailable.');
          return;
        }
        try {
          let curStatus = await virt.status?.(virtId).catch(() => null);
          if (!curStatus || curStatus.state !== 'running') {
            setVirtualBootBusy(true);
            curStatus = await virt.start(virtId, { headless: true });
            const t0 = Date.now();
            while (active && Date.now() - t0 < 90000) {
              const b = await virt.bootStatus?.(virtId).catch(() => null);
              if (b?.adbAuthorized || b?.launcherReady || b?.grpcBooted) break;
              await new Promise(r => setTimeout(r, 1500));
            }
            if (active) {
              const refreshedList = await virt.list?.().catch(() => null);
              if (refreshedList?.instances) {
                setVirtualMirrorInstances(refreshedList.instances.filter(i => i.source === 'managed'));
              }
            }
            setVirtualBootBusy(false);
          }
          if (!active) return;
          const h264Res = await virt.h264Start?.(virtId, {
            maxFps: effectiveFps,
            maxSize: streamResolution,
            bitRate: streamBitRate
          }).catch(() => ({ started: false }));

          if (!h264Res?.started) {
            await virt.frameStart?.(virtId, { maxFps: superFastActive ? premiumFeatures.streamProfile.virtualFrameFps : Math.min(60, effectiveFps), width: 0, height: 0 });
          } else {
            await virt.frameStart?.(virtId, { maxFps: premiumFeatures.streamProfile.virtualFrameFps, width: 0, height: 0 }).catch(() => {});
          }
          await virt.audioStart?.(virtId, {}).catch(() => {});

          if (!active) return;
          if (curStatus?.width && curStatus?.height) {
            setDeviceScreenSize({ width: curStatus.width, height: curStatus.height });
          }
          setStreamActive(true);
          setMirrorError('');
          requestAnimationFrame(() => mirrorWrapRef.current?.focus({ preventScroll: true }));
        } catch (error) {
          setVirtualBootBusy(false);
          if (!active) return;
          setStreamActive(false);
          setMirrorError(error?.message || 'Virtual Android stream failed.');
        }
        return;
      }

      window.androidDesk
        .startStream(selectedSerial, {
          maxFps: effectiveFps,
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
          setMirrorError('');
          window.androidDesk.getDeviceOrientation?.(selectedSerial).then(res => {
            if (active && typeof res?.autoRotate === 'boolean') {
              setPhoneAutoRotate(res.autoRotate);
            }
          }).catch(() => {});
          requestAnimationFrame(() => mirrorWrapRef.current?.focus({ preventScroll: true }));
        })
        .catch(error => {
          if (!active) return;
          setStreamActive(false);
          setMirrorError(error?.message || 'H.264 stream failed.');
        });
    }, 20);

    return () => {
      active = false;
      clearTimeout(startTimer);
      setStreamActive(false);
      unsubClosed?.();
      unsubAudio?.();
      audioEngine.dispose();
      if (audioEngineRef.current === audioEngine) {
        audioEngineRef.current = null;
      }
      // Only stop backend stream if user explicitly stopped this device (not on preview switch).
      if (!mirroringDevicesRef.current[selectedSerial]) {
        if (isVirt) {
          window.androidDesk.virtual?.h264Stop?.(virtId).catch(() => {});
          window.androidDesk.virtual?.frameStop?.(virtId).catch(() => {});
          window.androidDesk.virtual?.audioStop?.(virtId).catch(() => {});
        } else {
          window.androidDesk.stopStream?.(selectedSerial).catch(() => {});
        }
      }
    };
  }, [mirroring, selectedSerial, mirrorFps, streamResolution, superFastActive]);

  // ==========================================
  // MOUSE COORDINATE CONVERSION
  // ==========================================

  const getAndroidCoordinates = (clientX, clientY) => {
    const surface = mirrorCanvasRef.current;
    if (!surface) return null;

    const targetWidth = surface.width || deviceScreenSizeRef.current?.width || 0;
    const targetHeight = surface.height || deviceScreenSizeRef.current?.height || 0;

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
    if (!mirroring || !selectedSerial || !streamActive) return;

    event.currentTarget.focus({ preventScroll: true });
    audioEngineRef.current?.resume();

    if (keymapMode === 'play' && keymapRuntimeRef.current?.isMouseEventMapped(event)) {
      event.preventDefault();
      return;
    }

    if (event.button === 2) {
      event.preventDefault();
      if (isVirtualSelected) {
        window.androidDesk.virtual?.sendBack?.(selectedVirtualId).catch(() => {});
      } else {
        window.androidDesk.mirrorBackOrScreenOn?.(selectedSerial).catch(() => {});
      }
      return;
    }

    if (event.button !== 0) return;

    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      /* ignore */
    }

    const pt = getAndroidCoordinates(event.clientX, event.clientY);
    if (!pt) return;

    pointerStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      time: Date.now(),
      streamDown: true,
      lastPt: pt
    };

    setTouchError('');
    if (isVirtualSelected) {
      const vw = selectedVirtualInstance?.width || pt.width;
      const vh = selectedVirtualInstance?.height || pt.height;
      const vx = Math.round((pt.x / pt.width) * vw);
      const vy = Math.round((pt.y / pt.height) * vh);
      window.androidDesk.virtual?.touchDown?.(selectedVirtualId, 0, vx, vy).catch(err => {
        setTouchError(err?.message || 'Virtual touch input failed.');
      });
    } else {
      window.androidDesk.mirrorTouch?.(selectedSerial, 0, 0, pt.x, pt.y, pt.width, pt.height).catch(err => {
        setTouchError(err?.message || 'Android touch input failed.');
      });
    }
  };

  const handleMirrorMouseDown = event => {
    if (!mirroring || !selectedSerial || !streamActive) return;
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
    if (isVirtualSelected) {
      const vw = selectedVirtualInstance?.width || pt.width;
      const vh = selectedVirtualInstance?.height || pt.height;
      const vx = Math.round((pt.x / pt.width) * vw);
      const vy = Math.round((pt.y / pt.height) * vh);
      window.androidDesk.virtual?.touchMove?.(selectedVirtualId, 0, vx, vy).catch(() => {});
    } else {
      window.androidDesk.mirrorTouch?.(selectedSerial, 2, 0, pt.x, pt.y, pt.width, pt.height).catch(() => {});
    }
  };

  const handleMirrorPointerUp = async event => {
    if (keymapMode === 'play' && keymapRuntimeRef.current?.isMouseEventMapped(event)) {
      pointerStartRef.current = null;
      return;
    }

    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      /* ignore */
    }

    if (!start || !mirroring || !selectedSerial) return;

    if (start.streamDown) {
      const pt = getAndroidCoordinates(event.clientX, event.clientY) || start.lastPt;
      if (pt) {
        if (isVirtualSelected) {
          const vw = selectedVirtualInstance?.width || pt.width;
          const vh = selectedVirtualInstance?.height || pt.height;
          const vx = Math.round((pt.x / pt.width) * vw);
          const vy = Math.round((pt.y / pt.height) * vh);
          window.androidDesk.virtual?.touchUp?.(selectedVirtualId, 0, vx, vy).catch(err => {
            setTouchError(err?.message || 'Virtual touch input failed.');
          });
        } else {
          window.androidDesk.mirrorTouch?.(selectedSerial, 1, 0, pt.x, pt.y, pt.width, pt.height).catch(err => {
            setTouchError(err?.message || 'Android touch input failed.');
          });
        }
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
    if (!mirroring || !selectedSerial || !streamActive) return;
    const pt = getAndroidCoordinates(event.clientX, event.clientY);
    if (!pt) return;
    event.preventDefault();
    if (isVirtualSelected) {
      const vw = selectedVirtualInstance?.width || pt.width;
      const vh = selectedVirtualInstance?.height || pt.height;
      const vx = Math.round((pt.x / pt.width) * vw);
      const vy = Math.round((pt.y / pt.height) * vh);
      const dy = event.deltaY ? -Math.sign(event.deltaY) * Math.min(260, Math.max(80, Math.abs(event.deltaY))) : 0;
      if (dy) {
        const y2 = Math.max(10, Math.min(vh - 10, vy + dy));
        window.androidDesk.virtual?.touchSwipe?.(selectedVirtualId, vx, vy, vx, y2, 120).catch(() => {});
      }
      return;
    }
    const hScroll = event.deltaX ? -Math.sign(event.deltaX) * Math.min(1, Math.abs(event.deltaX) / 120) : 0;
    const vScroll = event.deltaY ? -Math.sign(event.deltaY) * Math.min(1, Math.abs(event.deltaY) / 120) : 0;
    window.androidDesk.mirrorScroll?.(selectedSerial, pt.x, pt.y, pt.width, pt.height, hScroll, vScroll).catch(() => {});
  };

  // ==========================================
  // KEYBOARD CONTROL
  // ==========================================

  const handleMirrorKeyDown = async event => {
    if (!mirroring || !selectedSerial || !streamActive) return;

    if (keymapMode === 'play' && keymapRuntimeRef.current?.handleKeyDown(event)) {
      return;
    }

    // Do not interfere with operating-system shortcuts.
    if (event.altKey || event.metaKey) return;

    const key = event.key;
    const lowerKey = key.toLowerCase();

    // Prevent browser/Electron shortcuts while controlling Android.
    if ((event.ctrlKey && (lowerKey === 'r' || lowerKey === 'w')) || event.code === 'F5' || event.code === 'F11') {
      event.preventDefault();
      return;
    }

    // Ignore modifier-only keys.
    if (key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta' || key === 'CapsLock') {
      return;
    }

    try {
      setKeyboardError('');

      // Send printable characters (excluding Space) via scrcpy INJECT_TEXT for exact symbols/case.
      if (key.length === 1 && key !== ' ' && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        if (!event.repeat) {
          if (isVirtualSelected) {
            await window.androidDesk.virtual?.keyText?.(selectedVirtualId, key);
          } else {
            await window.androidDesk.mirrorText(selectedSerial, key);
          }
        }
        return;
      }

      const androidCode = event.code === 'Escape' ? 4 : ANDROID_KEYCODE_MAP[event.code];
      if (androidCode) {
        event.preventDefault();
        const meta = getAndroidMetaState(event);
        if (isVirtualSelected) {
          await window.androidDesk.virtual?.keyEvent?.(selectedVirtualId, 'keydown', androidCode, key);
        } else {
          await window.androidDesk.mirrorKeyEvent?.(selectedSerial, 0, androidCode, event.repeat ? 1 : 0, meta);
        }
      }
    } catch (error) {
      setKeyboardError(error.message || 'Keyboard input failed.');
    }
  };

  const handleMirrorKeyUp = event => {
    if (keymapMode === 'play' && keymapRuntimeRef.current?.handleKeyUp(event)) {
      return;
    }
    if (mirroring && selectedSerial && streamActive) {
      if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.altKey) return;
      const androidCode = event.code === 'Escape' ? 4 : ANDROID_KEYCODE_MAP[event.code];
      if (androidCode) {
        event.preventDefault();
        if (isVirtualSelected) {
          window.androidDesk.virtual?.keyEvent?.(selectedVirtualId, 'keyup', androidCode, event.key).catch(() => {});
        } else {
          window.androidDesk.mirrorKeyEvent?.(selectedSerial, 1, androidCode, 0, getAndroidMetaState(event)).catch(() => {});
        }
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
      const effectiveFps = superFastActive ? Math.max(mirrorFps, 164) : mirrorFps;
      const effectiveBitRate = superFastActive ? 24_000_000 : undefined;
      await window.androidDesk.startScrcpy(serial, {
        maxFps: effectiveFps,
        ...(effectiveBitRate ? { bitRate: effectiveBitRate } : {})
      });
      setScrcpySerial(serial);
      setNotice(`scrcpy opened for ${serial} (${effectiveFps} FPS cap${superFastActive ? ' · Super Fast' : ''}).`);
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
        setNotice(`Launch requested: ${packageName} · Loaded keymap "${matchedProfile.name}"`);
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

  const handleSupabaseLogin = useCallback(async ({ email, password }) => {
    const res = await auth.login({ email, password });
    if (res?.session?.user?.id) {
      setShowLogin(false);
    }
    return res;
  }, [auth]);

  if (!auth.authLoaded) {
    return (
      <div className="login-shell">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <div className="login-brand" style={{ justifyContent: 'center' }}>
            <div className="brand-mark"><Layers3 size={18} /></div>
            <div>
              <strong>EmuDesk</strong>
              <span>RESTORING SESSION</span>
            </div>
          </div>
          <p className="login-subtitle">Checking authentication state…</p>
        </div>
      </div>
    );
  }

  if (showLogin) {
    return (
      <LoginPage
        legacyAccounts={legacyAccounts}
        onLogin={handleSupabaseLogin}
        onRegister={auth.register}
        onResendVerification={auth.resendVerification}
        onForgotPassword={auth.forgotPassword}
        onResetPassword={auth.resetPassword}
        onSkip={() => setShowLogin(false)}
        busy={auth.authBusy}
        error={auth.authError}
        notice={auth.authNotice}
        pendingVerificationEmail={auth.pendingVerificationEmail}
        passwordRecoveryMode={auth.passwordRecoveryMode}
      />
    );
  }

  return (
    <>
      {appTimer?.expired && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(9, 9, 11, 0.86)',
            backdropFilter: 'blur(8px)',
            display: 'grid',
            placeItems: 'center',
            padding: 20
          }}
        >
          <div
            className="panel"
            style={{ width: '100%', maxWidth: 440, textAlign: 'center', padding: 24, display: 'grid', gap: 10 }}
          >
            <h2 style={{ margin: 0 }}>
              {(appTimer.limitSeconds || 7200) >= 21600 ? '6-Hour Session Limit Reached' : '2-Hour Session Limit Reached'}
            </h2>
            <p style={{ margin: 0, fontSize: 13, opacity: 0.85 }}>
              {(appTimer.limitSeconds || 7200) >= 21600
                ? 'EmuDesk has reached its 6-hour Premium application time limit and is closing automatically.'
                : 'EmuDesk has reached its 2-hour application time limit and is closing automatically.'}
            </p>
          </div>
        </div>
      )}
      {showConnectNote && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(9, 9, 11, 0.82)',
            display: 'grid',
            placeItems: 'center',
            padding: 20
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 520,
              background: themeMode === 'dark' ? '#0d1017' : '#ffffff',
              color: themeMode === 'dark' ? '#ffffff' : '#09090b',
              border: themeMode === 'dark' ? '2px solid #a855f7' : '2px solid #eab308',
              borderRadius: 16,
              padding: '26px 28px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)'
            }}
          >
            <div
              style={{
                display: 'inline-block',
                fontSize: 10,
                fontWeight: 700,
                letterSpacing: '1.1px',
                padding: '4px 10px',
                borderRadius: 999,
                background: themeMode === 'dark' ? '#1e1530' : '#fef9c3',
                color: themeMode === 'dark' ? '#facc15' : '#09090b',
                border: themeMode === 'dark' ? '1px solid #7e22ce' : '1px solid #eab308',
                marginBottom: 12
              }}
            >
              QUICK START GUIDE
            </div>
            <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>How to Connect Your Mobile to EmuDesk</h2>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: themeMode === 'dark' ? '#d8b4fe' : '#52525b' }}>
              Follow these steps to mirror and control your Android phone on your PC without touching it:
            </p>
            <ol style={{ margin: '0 0 20px 20px', display: 'grid', gap: 8, fontSize: 13, lineHeight: 1.45, padding: 0 }}>
              <li><strong>Enable Developer Options:</strong> Open <b>Settings → About phone</b> on your mobile and tap <b>Build number</b> 7 times.</li>
              <li><strong>Turn On USB Debugging:</strong> Go to <b>Settings → Developer options</b> and enable <b>USB debugging</b>.</li>
              <li><strong>Connect USB Cable:</strong> Plug your mobile into your PC or laptop using a USB data cable.</li>
              <li><strong>Allow Debugging Prompt:</strong> Unlock your phone and tap <b>Allow</b> on the <i>&quot;Allow USB debugging?&quot;</i> popup.</li>
              <li><strong>Start Mirroring:</strong> Select your device in <b>Live screen mirroring</b> and click <b>Start mirroring</b>.</li>
            </ol>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="primary-btn"
                style={{ minWidth: 120, height: 40, fontSize: 14, fontWeight: 700 }}
                onClick={() => setShowConnectNote(false)}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" style={{ overflow: 'hidden', padding: 0 }}>
            <img src="./icon.png" alt="EmuDesk" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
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
          <AppWindow size={18} />
          Overview
          {activePage === 'overview' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'devices' ? 'active' : ''}`}
          onClick={() => setActivePage('devices')}
        >
          <Smartphone size={18} />
          Devices
          {activePage === 'devices' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'apps' ? 'active' : ''}`}
          onClick={() => setActivePage('apps')}
        >
          <Download size={18} />
          App management
          {activePage === 'apps' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'emulator' ? 'active' : ''}`}
          onClick={() => setActivePage('emulator')}
        >
          <Cpu size={18} />
          Built-in Emulator
          {activePage === 'emulator' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'instances' ? 'active' : ''}`}
          onClick={() => setActivePage('instances')}
        >
          <Monitor size={18} />
          Virtual devices
          {activePage === 'instances' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'gamecenter' ? 'active' : ''}`}
          onClick={() => setActivePage('gamecenter')}
        >
          <LayoutGrid size={18} />
          Game Center
          {activePage === 'gamecenter' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'virtual' ? 'active' : ''}`}
          onClick={() => setActivePage('virtual')}
        >
          <Layers3 size={18} />
          Virtual Android
          {activePage === 'virtual' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'overview' ? 'active' : ''}`}
          onClick={() => {
            setActivePage('overview');
            requestAnimationFrame(() => {
              document.getElementById('overview-game-controls')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
          }}
        >
          <Gamepad2 size={18} />
          Game controls
          {keymapMode !== 'off' && (
            <span className="pill good" style={{ marginLeft: 'auto', fontSize: 8, padding: '2px 5px' }}>
              {keymapMode === 'play' ? 'PLAY' : 'EDIT'}
            </span>
          )}
        </button>

        <div className="nav-label tools-label">TOOLS</div>

        <button
          className={`nav-item ${activePage === 'sdk' ? 'active' : ''}`}
          onClick={() => {
            setActivePage('sdk');
            refreshSdkStatus(false);
          }}
        >
          <HardDrive size={18} />
          Android SDK
          {activePage === 'sdk' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'performance' ? 'active' : ''}`}
          onClick={() => {
            setActivePage('performance');
            handleSampleTelemetry();
          }}
        >
          <Cpu size={18} />
          Performance
          {activePage === 'performance' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'about' ? 'active' : ''}`}
          onClick={() => setActivePage('about')}
        >
          <Info size={18} />
          About &amp; Monetization
          {activePage === 'about' && <span className="nav-dot" />}
        </button>

        <button
          className={`nav-item ${activePage === 'upgrade' ? 'active' : ''}`}
          onClick={() => setActivePage('upgrade')}
        >
          <Crown size={18} />
          Upgrade / Premium
          <span
            className={`pill ${isPremium ? 'good' : ''}`}
            style={{ marginLeft: 'auto', fontSize: 8, padding: '2px 5px' }}
          >
            {isPremium ? 'PRO' : 'UPGRADE'}
          </span>
        </button>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon">
              <HardDrive size={18} />
            </div>

            <strong>{sdkStatus?.ready ? 'Built-in SDK Ready' : 'Built-in SDK'}</strong>

            <p>
              {sdkStatus?.ready
                ? `ADB ${sdkStatus.adbVersion || ''} and scrcpy ${sdkStatus.scrcpyVersion || ''} are verified and self-contained.`
                : (sdkStatus?.recoveryHint || 'Self-contained ADB & scrcpy runtime. Repair or verify anytime.')}
            </p>

            <button
              type="button"
              className="help-link"
              onClick={() => {
                setActivePage('sdk');
                refreshSdkStatus(false);
              }}
            >
              Android SDK Center
              <ChevronRight size={13} />
            </button>
          </div>

          <div
            className="profile"
            onClick={() => setShowLogin(true)}
            title={auth.user ? `Signed in as ${auth.user.email} (${auth.entitlement.effective_plan.toUpperCase()})` : 'Sign in with email'}
            style={{ cursor: 'pointer' }}
          >
            <div className="avatar">
              {auth.user
                ? (auth.profile?.display_name || auth.user.email).slice(0, 2).toUpperCase()
                : 'ED'}
            </div>

            <div style={{ minWidth: 0, flex: 1 }}>
              <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
                {auth.user ? (auth.profile?.display_name || auth.user.email.split('@')[0]) : 'Guest workspace'}
              </strong>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
                {auth.user ? `${auth.user.email} · ${auth.entitlement.effective_plan.toUpperCase()}` : 'Sign in with email'}
              </span>
            </div>

            {auth.user ? (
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
              {activePage === 'overview' && 'Mirroring & Controls'}
              {activePage === 'about' && 'About & Monetization'}
              {activePage === 'devices' && 'Devices'}
              {activePage === 'apps' && 'App management'}
              {activePage === 'instances' && 'Virtual devices'}
              {activePage === 'gamecenter' && 'Game Center'}
              {activePage === 'virtual' && 'Virtual Android'}
              {activePage === 'emulator' && 'Built-in Emulator'}
              {activePage === 'sdk' && 'Android SDK Center'}
              {activePage === 'performance' && 'Performance'}
              {activePage === 'upgrade' && 'Upgrade / Premium'}
            </b>
          </div>

          <div className="top-actions">
            <button
              type="button"
              className="secondary-btn"
              style={{ height: 30, padding: '0 10px', fontSize: 10 }}
              onClick={() => setThemeMode(prev => (prev === 'light' ? 'dark' : 'light'))}
              title={themeMode === 'light' ? 'Switch to Night Mode (Dark)' : 'Switch to Day Mode (Light)'}
            >
              {themeMode === 'light' ? <Sun size={13} /> : <Moon size={13} />}
              {themeMode === 'light' ? 'Day Mode' : 'Night Mode'}
            </button>

            <button
              type="button"
              className="secondary-btn"
              style={{ height: 30, padding: '0 10px', fontSize: 10 }}
              onClick={() => {
                const next = activeDeviceTarget === 'PHYSICAL_USB_ANDROID'
                  ? 'BUILT_IN_VIRTUAL_ANDROID'
                  : 'PHYSICAL_USB_ANDROID';
                setActiveDeviceTarget(next);
                window.androidDesk.setActiveDeviceTarget?.(next).catch(() => {});
                setActivePage(next === 'BUILT_IN_VIRTUAL_ANDROID' ? 'virtual' : 'overview');
              }}
              title="Switch active device view & input target between Physical USB Android and Built-in Virtual Android"
            >
              {activeDeviceTarget === 'BUILT_IN_VIRTUAL_ANDROID' ? 'Target: Virtual Android' : 'Target: Physical USB'}
            </button>

            {appTimer && typeof appTimer.remainingSeconds === 'number' && (
              <div
                className="connection"
                style={{
                  borderColor: appTimer.remainingSeconds <= 300 ? '#f59e0b' : undefined,
                  color: appTimer.remainingSeconds <= 300 ? '#f59e0b' : undefined,
                }}
                title={
                  (appTimer.limitSeconds || 7200) >= 21600
                    ? 'Whole-application 6-hour Premium session time limit'
                    : 'Whole-application 2-hour session time limit'
                }
              >
                {formatTimer(appTimer.remainingSeconds)}
              </div>
            )}

            <button
              type="button"
              className={isPremium ? 'secondary-btn' : 'primary-btn'}
              style={{ height: 30, padding: '0 10px', fontSize: 10.5 }}
              onClick={() => setActivePage('upgrade')}
              title={isPremium ? 'Manage EmuDesk Premium' : 'Upgrade to EmuDesk Premium (Adsless, 6-hr limit, Super Fast)'}
            >
              <Crown size={13} />
              {isPremium ? (superFastActive ? 'PRO · Super Fast' : 'PRO') : 'Upgrade'}
            </button>

            <div
              className={`connection ${internetOnline ? 'online' : ''}`}
              title={internetOnline ? 'Internet connected (Dual Device ready)' : 'Offline mode — Physical USB ADB & installed Virtual AVD remain available'}
            >
              <span />
              {internetOnline ? 'Online' : 'Offline · USB Ready'}
            </div>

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
                {updatingApp ? 'Updating…' : `Update v${updateInfo.latestVersion}`}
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

            <div
              className={`connection ${status.ready ? 'online' : ''}`}
              onClick={() => {
                setActivePage('sdk');
                refreshSdkStatus(false);
              }}
              style={{ cursor: 'pointer' }}
              title="Open Android SDK Center"
            >
              <span />
              {status.ready ? 'Built-in SDK Ready' : 'SDK Repair Needed'}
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
          <section className="welcome-row">
            <div>
              <div className="eyebrow">ANDROID SCREEN MIRRORING &amp; GAMING</div>

              <h1>Your Android screen, on your PC.</h1>

              <p>
                Connect your Android device, mirror its screen and configure
                keyboard and mouse controls for supported games.
              </p>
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
                  ? `${streamMetrics.streamFps} FPS · ${streamMetrics.renderHz} Hz`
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
                <strong>Built-in Android SDK Needs Repair</strong>

                <p>
                  {sdkStatus?.recoveryHint || status.message || 'Core built-in ADB or scrcpy binaries could not be verified.'}
                </p>

                <button
                  type="button"
                  className="help-link"
                  onClick={() => {
                    setActivePage('sdk');
                    refreshSdkStatus(false);
                  }}
                >
                  Open Android SDK Center
                  <ChevronRight size={14} />
                </button>
              </div>

              <button className="primary-btn" disabled={sdkBusy} onClick={handleRepairSdk}>
                Repair SDK
              </button>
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
                      {device.model ? `${device.model} (${device.serial})` : device.serial} — Physical Android ({device.state})
                    </option>
                  ))}

                  {virtualMirrorInstances.map(inst => (
                    <option
                      key={`virtual:${inst.id}`}
                      value={`virtual:${inst.id}`}
                    >
                      {inst.name} — Built-in Virtual Android ({inst.state === 'running' ? 'Running' : 'Stopped'})
                    </option>
                  ))}
                </select>

                {isVirtualSelected ? (
                  <button
                    className="secondary-btn"
                    disabled={virtualBootBusy}
                    onClick={async () => {
                      setVirtualBootBusy(true);
                      setMirrorError('');
                      try {
                        await window.androidDesk.virtual?.restart?.(selectedVirtualId);
                        await refresh();
                      } catch (err) {
                        setMirrorError(err?.message || 'Unable to restart Virtual Android.');
                      } finally {
                        setVirtualBootBusy(false);
                      }
                    }}
                    title="Restart Built-in Virtual Android without affecting physical USB mirroring"
                  >
                    <RefreshCw size={14} className={virtualBootBusy ? 'spin' : ''} />
                    {virtualBootBusy ? 'Restarting…' : 'Restart VM'}
                  </button>
                ) : !scrcpyRunning ? (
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
                    ? `Streaming (${streamMetrics.streamFps} FPS · ${streamMetrics.renderHz} Hz)`
                    : 'Mirroring stopped'}
                </strong>

                {superFastActive && (
                  <span className="pill good" style={{ fontSize: 10, padding: '2px 7px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Zap size={11} />
                    Super Fast
                  </span>
                )}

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
                    value="stream"
                    onChange={() => setMirrorMode('stream')}
                    title="Mirror transport mode"
                  >
                    <option value="stream">H.264 Stream</option>
                  </select>

                  <select
                    className="mirror-select"
                    style={{ height: 29, minWidth: 102, fontSize: 10 }}
                    value={mirrorFps}
                    onChange={event => setMirrorFps(Number(event.target.value))}
                    title="Target FPS / refresh cap"
                  >
                    <option value={60}>60 FPS</option>
                    <option value={90}>90 FPS</option>
                    <option value={120}>120 FPS</option>
                    <option value={144}>144 Hz</option>
                    <option value={164}>164 Hz</option>
                  </select>

                  <select
                    className="mirror-select"
                    style={{ height: 29, minWidth: 105, fontSize: 10 }}
                    value={deviceOrientationMode}
                    onChange={event => {
                      const nextMode = event.target.value;
                      setDeviceOrientationMode(nextMode);
                      if (activeAdbSerial) {
                        window.androidDesk.setDeviceOrientation?.(activeAdbSerial, nextMode).then(res => {
                          if (typeof res?.autoRotate === 'boolean') setPhoneAutoRotate(res.autoRotate);
                        }).catch(() => {});
                      }
                    }}
                    title={phoneAutoRotate ? 'Device orientation (Auto preserves phone sensor rotation)' : 'Phone auto-rotate is off — choose Landscape/Portrait or Auto to re-enable'}
                  >
                    <option value="auto">Auto Rotate</option>
                    <option value="landscape">Landscape</option>
                    <option value="portrait">Portrait</option>
                  </select>

                  {mirrorMode === 'stream' && (
                    <select
                      className="mirror-select"
                      style={{ height: 29, minWidth: 84, fontSize: 10 }}
                      value={streamResolution}
                      onChange={event => setStreamResolution(Number(event.target.value))}
                      title="Stream resolution cap (lower encodes faster at 120-164Hz)"
                    >
                      <option value={960}>960p</option>
                      <option value={1280}>1280p</option>
                      <option value={1920}>1920p</option>
                      <option value={0}>Native</option>
                    </select>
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

                  <select
                    className="mirror-select"
                    style={{ height: 29, minWidth: 105, fontSize: 10 }}
                    value={deviceOrientationMode}
                    onChange={event => {
                      const nextMode = event.target.value;
                      setDeviceOrientationMode(nextMode);
                      if (activeAdbSerial) {
                        window.androidDesk.setDeviceOrientation?.(activeAdbSerial, nextMode).then(res => {
                          if (typeof res?.autoRotate === 'boolean') setPhoneAutoRotate(res.autoRotate);
                        }).catch(() => {});
                      }
                    }}
                    title={phoneAutoRotate ? 'Device orientation (Auto preserves phone sensor rotation)' : 'Phone auto-rotate is off — choose Landscape/Portrait or Auto to re-enable'}
                  >
                    <option value="auto">Auto Rotate</option>
                    <option value="landscape">Landscape</option>
                    <option value="portrait">Portrait</option>
                  </select>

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
                {mirroring && selectedSerial ? (
                  <div
                    ref={mirrorWrapRef}
                    className="mirror-screen-wrap"
                    tabIndex={0}
                    onPointerDown={handleMirrorPointerDown}
                    onPointerMove={handleMirrorPointerMove}
                    onPointerUp={handleMirrorPointerUp}
                    onPointerCancel={handleMirrorPointerCancel}
                    onBlur={handleMirrorPointerCancel}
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
                    <StreamCanvas
                      serial={selectedSerial}
                      active={mirroring}
                      isVirtual={isVirtualSelected}
                      virtualId={selectedVirtualId}
                      canvasRef={mirrorCanvasRef}
                      largeScreen={largeMirror}
                      onDimensions={dims => {
                        setDeviceScreenSize(prev =>
                          prev && prev.width === dims.width && prev.height === dims.height ? prev : dims
                        );
                      }}
                      onMetrics={setStreamMetrics}
                      onError={msg => setMirrorError(msg)}
                    />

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
                    ? `${isVirtualSelected ? 'Built-in Virtual Android' : 'Physical USB'} · ${streamMetrics.streamFps} FPS / ${mirrorFps} target · ${streamMetrics.renderHz} Hz · Render ${streamMetrics.renderMs ?? 0} ms · Dropped ${streamMetrics.droppedFrames ?? 0}${deviceScreenSize ? ` · ${deviceScreenSize.width}×${deviceScreenSize.height}` : ''}`
                    : virtualBootBusy
                      ? 'Booting Built-in Virtual Android…'
                      : 'Ready to connect'}
                </span>

                {mirrorError && (
                  <span className="mirror-error">{mirrorError}</span>
                )}
              </div>
            </div>
          </section>

          {/* GAME CONTROLS & KEYMAPPING (IN OVERVIEW) */}
          <div id="overview-game-controls" style={{ marginTop: 20 }}>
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
            onJumpToMirror={() => {
              setActivePage('overview');
              mirrorPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
          />
          </div>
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

          {/* BUILT-IN EMULATOR */}
          <div className={activePage === 'emulator' ? '' : 'page-hidden'}>
          <BuiltInEmulatorPanel
            active={activePage === 'emulator'}
            sdkStatus={sdkStatus}
            emulatorCompat={emulatorCompat}
            systemImages={systemImages}
            telemetry={telemetry}
            onInstallOptionalSdk={handleInstallOptionalSdk}
            onOpenPlayerWorkspace={() => setActivePage('virtual')}
            onOpenSdkCenter={() => {
              setActivePage('sdk');
              refreshSdkStatus(false);
            }}
          />
          </div>

          {/* ANDROID SDK CENTER */}
          <div className={activePage === 'sdk' ? '' : 'page-hidden'}>
          <AndroidSdkCenterPanel
            sdkStatus={sdkStatus}
            emulatorCompat={emulatorCompat}
            devices={status.devices}
            diagnosticLogs={logs}
            busy={sdkBusy}
            error={sdkError}
            progressLogs={sdkProgressLogs}
            onVerify={() => refreshSdkStatus(true)}
            onRepair={handleRepairSdk}
            onRestartAdb={handleRestartAdb}
            onOpenFolder={() => window.androidDesk.openSdkManager()}
            onInstallOptional={handleInstallOptionalSdk}
            onRefresh={() => refreshSdkStatus(false)}
          />
          </div>

          {/* VIRTUAL ANDROID GAME CENTER & PLAYER WORKSPACE */}
          <div className={activePage === 'virtual' || activePage === 'gamecenter' ? '' : 'page-hidden'}>
            <VirtualAndroidPage
              active={activePage === 'virtual' || activePage === 'gamecenter'}
              entryPage={activePage}
              onNavigatePage={setActivePage}
              profiles={keymapProfiles}
              onSaveProfile={handleSaveProfile}
              onDeleteProfile={handleDeleteProfile}
              onResetDefaults={handleResetDefaults}
              onImportProfile={handleImportProfile}
              onExportProfile={handleExportProfile}
              onUpdateProfile={handleUpdateProfile}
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
                  onClick={() => {
                    setActivePage('sdk');
                    refreshSdkStatus(false);
                  }}
                >
                  <Settings2 size={15} />
                  Android SDK Center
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
                        {img.api} · {img.tag} ({img.abi})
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
                  {avdBusy ? 'Creating…' : 'Create AVD'}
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
                      <span>Android Virtual Device · Local profile</span>
                    </div>

                    <div className="device-state">
                      <i />
                      Available
                    </div>

                    <button
                      className="launch-btn"
                      disabled={!status.ready}
                      onClick={() => {
                        const effectiveProfile = superFastActive && emulatorProfile === 'balanced'
                          ? (premiumFeatures.streamProfile.emulatorProfile || 'performance')
                          : emulatorProfile;
                        action(
                          () => window.androidDesk.startEmulator(name, effectiveProfile),
                          `Starting ${name} (${effectiveProfile})…`
                        );
                      }}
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
                    {!sdkStatus?.emulatorAvailable || !systemImages.length
                      ? 'Optional Emulator Runtime Needed'
                      : 'No virtual devices yet'}
                  </strong>

                  <p>
                    {!sdkStatus?.emulatorAvailable || !systemImages.length
                      ? 'Physical phone ADB and scrcpy mirroring work out of the box. Install optional Android Emulator components in Android SDK Center to run local AVDs.'
                      : 'Click "Create AVD" above to create an Android Virtual Device inside EmuDesk.'}
                  </p>

                  {!sdkStatus?.emulatorAvailable || !systemImages.length ? (
                    <button
                      type="button"
                      className="help-link"
                      onClick={() => {
                        setActivePage('sdk');
                        refreshSdkStatus(false);
                      }}
                    >
                      Open Android SDK Center
                      <ChevronRight size={13} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="help-link"
                      onClick={() => setShowCreateAvd(true)}
                    >
                      Create AVD
                      <ChevronRight size={13} />
                    </button>
                  )}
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
                  background: '#ffffff',
                  border: '1px solid #e4e4e7',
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
                    <h3 style={{ margin: 0, fontSize: 17, color: '#09090b' }}>Device information</h3>
                    <p style={{ margin: '5px 0 0', color: '#3f3f46', fontSize: 12 }}>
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
                        background: '#f8f8fa',
                        border: '1px solid #e4e4e7',
                        borderRadius: 9,
                        minWidth: 0
                      }}
                    >
                      <div style={{
                        color: '#3f3f46',
                        fontSize: 11,
                        marginBottom: 5,
                        textTransform: 'uppercase',
                        letterSpacing: '.04em'
                      }}>
                        {label}
                      </div>
                      <div style={{
                        color: '#09090b',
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
                  {appsBusy ? 'Loading…' : 'Refresh apps'}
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
              <label style={{ fontSize: 13, color: '#3f3f46' }}>Target device</label>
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
                    {getDeviceModel(device)} — {device.serial}
                  </option>
                ))}
              </select>
              <input
                value={appsQuery}
                onChange={event => setAppsQuery(event.target.value)}
                placeholder="Search app or package name…"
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
                        {appsBusy ? 'Loading installed apps…' : appsSerial ? 'No matching user-installed apps. System apps are not included.' : 'Select a connected device, then click Refresh apps.'}
                      </div>
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <p style={{ marginTop: 10, color: '#52525b', fontSize: 12 }}>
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

          {activePage === 'overview' && (
            <>
              <AdContainer
                placementId={AD_PLACEMENTS.DASHBOARD_FOOTER}
                adsEnabled={effectiveAdsEnabled}
                analyticsEnabled={monetizationPrefs.analyticsEnabled}
                isMirroring={mirroring || Object.values(mirroringDevices).some(Boolean)}
                isGameplay={keymapMode === 'play'}
                isOnline={internetOnline}
                compact
              />
              <SponsorBanner
                sponsorshipsEnabled={monetizationPrefs.sponsorshipsEnabled}
                analyticsEnabled={monetizationPrefs.analyticsEnabled}
                compact
              />
            </>
          )}

          <footer>
            EMUDESK

            <span>
              Independent community project · Not affiliated with Google or BlueStacks
            </span>

            <span>v0.1.0 · Early development</span>
          </footer>
          </div>

          {activePage === 'about' && (
            <MonetizationSettingsPanel
              prefs={{ ...monetizationPrefs, adsEnabled: effectiveAdsEnabled }}
              onUpdatePrefs={updateMonetizationPrefs}
              isOnline={internetOnline}
              isMirroring={mirroring || Object.values(mirroringDevices).some(Boolean)}
              isGameplay={keymapMode === 'play'}
              isPremium={isPremium}
              appVersion={updateInfo?.currentVersion || '0.2.30'}
            />
          )}

          {activePage === 'upgrade' && (
            <UpgradePage
              auth={auth}
              isPremium={isPremium}
              superFastEnabled={superFastEnabled}
              onToggleSuperFast={handleToggleSuperFast}
              appTimer={appTimer}
              onOpenLogin={() => setShowLogin(true)}
              onBackOverview={() => setActivePage('overview')}
            />
          )}
        </div>
      </main>
    </div>
    </>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
