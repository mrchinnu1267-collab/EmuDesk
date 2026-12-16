import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowLeft, Copy, Cpu, Edit3, Gamepad2, Layers3, LayoutGrid, Lock, Maximize2, Minimize2, Monitor,
  PackagePlus, Play, Plus, RefreshCw, RotateCw, Search, Settings2, ShoppingBag, SlidersHorizontal, Square, Trash2,
  Volume2, VolumeX
} from 'lucide-react';
import MirrorKeymapOverlay from '../components/MirrorKeymapOverlay.jsx';
import GameControlsPanel from '../components/GameControlsPanel.jsx';
import { ANDROID_KEYCODE_MAP } from '../keymap/androidKeycodes.js';
import { createBlankProfile, createControl, createDefaultGamepadConfig } from '../keymap/presets.js';
import { KeymapRuntime } from '../keymap/runtime.js';
import { StreamAudioEngine } from '../audio/StreamAudioEngine.js';
import { createVirtualKeymapApi } from './virtualInputAdapter.js';
import { VirtualGamepadController } from './gamepadController.js';
import { findMatchingControlProfile, resolveLaunchProfileSelection } from './profileMatcher.js';
import { createVirtualFrameRenderer } from './webglRenderer.js';
import { createVirtualH264Decoder } from './h264Renderer.js';

const VIRTUAL_RESOLUTION_MODES = {
  '720p': { label: '720p (720×1600)', width: 720, height: 1600 },
  '900p': { label: '900p (900×2000)', width: 900, height: 2000 },
  '1080p': { label: '1080p (1080×2400)', width: 1080, height: 2400 },
  native: { label: 'Native', width: 0, height: 0 }
};

const VIRTUAL_FPS_MODES = ['auto', '60', '90', '100', '120'];

const VIRTUAL_QUALITY_MODES = {
  low: { label: 'Low (4 Mbps)', bitRate: 4_000_000 },
  balanced: { label: 'Balanced (8 Mbps)', bitRate: 8_000_000 },
  high: { label: 'High (12 Mbps)', bitRate: 12_000_000 },
  ultra: { label: 'Ultra (16 Mbps)', bitRate: 16_000_000 }
};

const INSTANCE_RESOLUTION_PRESETS = [
  { label: '720×1280 (HD)', width: 720, height: 1280, dpi: 320 },
  { label: '720×1600 (20:9)', width: 720, height: 1600, dpi: 320 },
  { label: '900×1600 (HD+)', width: 900, height: 1600, dpi: 360 },
  { label: '1080×1920 (FHD)', width: 1080, height: 1920, dpi: 420 },
  { label: '1080×2400 (FHD+)', width: 1080, height: 2400, dpi: 420 }
];

const GPU_RENDERER_LABELS = {
  auto: 'Auto',
  angle: 'ANGLE',
  swiftshader: 'SwiftShader'
};

export function validateInstanceFormInput(form) {
  const name = String(form?.name || '').trim();
  if (!name) return 'Instance name is required.';
  const cpu = Number(form.cpuCores);
  if (!Number.isInteger(cpu) || cpu < 1 || cpu > 6) return 'CPU cores must be between 1 and 6.';
  const ram = Number(form.ramMb);
  if (!Number.isInteger(ram) || ram < 1024 || ram > 16384) return 'RAM must be between 1024 MB and 16384 MB.';
  const w = Number(form.width);
  const h = Number(form.height);
  if (!Number.isInteger(w) || w < 480 || w > 3840 || !Number.isInteger(h) || h < 480 || h > 3840) {
    return 'Resolution width and height must be between 480 and 3840.';
  }
  const dpi = Number(form.dpi);
  if (!Number.isInteger(dpi) || dpi < 120 || dpi > 640) return 'DPI must be between 120 and 640.';
  if (!['auto', 'angle', 'swiftshader'].includes(form.gpuMode || 'auto')) {
    return 'Renderer must be Auto, ANGLE, or SwiftShader.';
  }
  return '';
}

export function buildVirtualViewportAspectRatio(width, height) {
  if (!width || !height) return '9 / 16';
  return `${width} / ${height}`;
}

export { findMatchingControlProfile, resolveLaunchProfileSelection };

export function filterGameCenterApps(apps = [], { search = '', category = 'All' } = {}) {
  const q = String(search || '').trim().toLowerCase();
  return (Array.isArray(apps) ? apps : []).filter(app => {
    const appCat = app.category || 'Apps';
    if (category !== 'All' && appCat !== category) return false;
    if (!q) return true;
    return String(app.name || '').toLowerCase().includes(q) || String(app.packageName || '').toLowerCase().includes(q);
  });
}

export default function VirtualAndroidPage({
  active = false,
  entryPage = 'virtual',
  onNavigatePage,
  profiles = [],
  onSaveProfile,
  onDeleteProfile,
  onResetDefaults,
  onImportProfile,
  onExportProfile,
  onUpdateProfile
}) {
  const virtualApi = window.androidDesk?.virtual;
  const [instances, setInstances] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Virtual workspace sub-navigation ('gamecenter' | 'device' | 'playstore' | 'games' | 'controls' | 'performance')
  const [virtualTab, setVirtualTab] = useState(entryPage === 'gamecenter' ? 'gamecenter' : 'device');
  const [virtualApps, setVirtualApps] = useState([]);
  const [appsMeta, setAppsMeta] = useState({ adbReady: false, playStoreInstalled: false });
  const [appsLoading, setAppsLoading] = useState(false);
  const [bootInfo, setBootInfo] = useState(null);
  const [gameSearch, setGameSearch] = useState('');
  const [gameCategory, setGameCategory] = useState('All');
  const [activeGame, setActiveGame] = useState(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  // Create & Multi-Instance Manager state
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: 'Play Store Gaming VM',
    apiLevel: 37,
    ramMb: 4096,
    cpuCores: 4,
    width: 1080,
    height: 2400,
    dpi: 420,
    gpuMode: 'auto',
    systemImage: ''
  });
  const [editingInstance, setEditingInstance] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    ramMb: 4096,
    cpuCores: 4,
    width: 1080,
    height: 2400,
    dpi: 420,
    gpuMode: 'auto'
  });
  const [confirmDeleteInstance, setConfirmDeleteInstance] = useState(null);
  const [availableImages, setAvailableImages] = useState([]);

  // Viewport & genuine stream metrics state (never fabricated)
  const [resolutionMode, setResolutionMode] = useState('720p');
  const [targetFpsMode, setTargetFpsMode] = useState('auto');
  const [transportMode, setTransportMode] = useState('h264'); // 'h264' | 'auto' | 'rgba'
  const [qualityMode, setQualityMode] = useState('high');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [audioMuted, setAudioMuted] = useState(false);
  const [audioStatus, setAudioStatus] = useState({
    status: 'stopped',
    sampleRate: 48000,
    channels: 2,
    latencyMs: 0,
    reason: ''
  });
  const [monitorHz, setMonitorHz] = useState(60);
  const [frameInfo, setFrameInfo] = useState({
    width: 0,
    height: 0,
    emulatorFps: 0,
    receivedFps: 0,
    decodedFps: 0,
    renderedFps: 0,
    droppedFrames: 0,
    deliveryDelayMs: 0,
    decodeDelayMs: 0,
    renderDelayMs: 0,
    inputLatencyMs: 0,
    rendererBackend: 'webgl2',
    hwAccelMode: 'prefer-hardware',
    activeTransport: 'stopped',
    streamStatus: 'stopped',
    streamError: '',
    hasFrame: false
  });
  const [sessionNonce, setSessionNonce] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [showControlsDrawer, setShowControlsDrawer] = useState(false);

  // Isolated virtual keymap state
  const [activeProfileId, setActiveProfileId] = useState('');
  const [keymapMode, setKeymapMode] = useState('off'); // 'off' | 'edit' | 'play'
  const [overlayOpacity, setOverlayOpacity] = useState(0.8);
  const [hudScale, setHudScale] = useState(1);
  const [selectedControlId, setSelectedControlId] = useState('');
  const [placementType, setPlacementType] = useState('');
  const [activeControlIds, setActiveControlIds] = useState(() => new Set());
  const [aimLocked, setAimLocked] = useState(false);
  const [gamepadStatus, setGamepadStatus] = useState({ connected: false, count: 0, id: '' });

  const stageRef = useRef(null);
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const runtimeRef = useRef(null);
  const gamepadRef = useRef(null);
  const virtualAudioRef = useRef(null);
  const lastInputPerfRef = useRef(0);
  const metricsCommitAtRef = useRef(0);
  const manualOverridesRef = useRef((() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('unimobile.virtual.manualProfiles') : '';
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  })());
  const pendingFrameRef = useRef(null);
  const drawRafRef = useRef(0);
  const pointerDownRef = useRef(null);

  const selectedInstance = useMemo(
    () => instances.find(item => item.id === selectedId) || instances[0] || null,
    [instances, selectedId]
  );
  const isRunning = selectedInstance?.state === 'running';
  const activeProfile = useMemo(
    () => profiles.find(p => p.id === activeProfileId) || profiles[0] || null,
    [profiles, activeProfileId]
  );

  const stateRef = useRef({});
  stateRef.current = {
    active,
    instanceId: selectedInstance?.id || '',
    isRunning,
    mode: keymapMode,
    profile: activeProfile
  };

  const refreshInstances = async () => {
    if (!virtualApi?.list) return;
    setLoading(true);
    try {
      const res = await virtualApi.list();
      const list = Array.isArray(res?.instances) ? res.instances : [];
      setInstances(list);
      if (list.length && !list.some(i => i.id === selectedId)) {
        setSelectedId(list[0].id);
      }
      setError('');
    } catch (err) {
      setError(err?.message || 'Failed to load virtual Android instances.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!active) return;
    refreshInstances();
    virtualApi?.getDisplayInfo?.().then(info => {
      if (info?.primaryHz) setMonitorHz(info.primaryHz);
    }).catch(() => {});
    window.androidDesk?.listSystemImages?.().then(res => {
      const imgs = Array.isArray(res?.images) ? res.images : [];
      setAvailableImages(imgs);
      const playImg = imgs.find(i => i.tag === 'google_apis_playstore') || imgs[0];
      if (playImg) {
        setCreateForm(prev => (prev.systemImage ? prev : { ...prev, systemImage: playImg.packageName }));
      }
    }).catch(() => {});
  }, [active]);

  const refreshVirtualApps = async (instanceId = selectedInstance?.id) => {
    if (!instanceId || !virtualApi?.listApps) return;
    setAppsLoading(true);
    try {
      const [appsRes, bootRes] = await Promise.all([
        virtualApi.listApps(instanceId, { includeGameMeta: true }),
        virtualApi.bootStatus?.(instanceId).catch(() => null)
      ]);
      setVirtualApps(Array.isArray(appsRes?.apps) ? appsRes.apps : []);
      setAppsMeta({
        adbReady: Boolean(appsRes?.adbReady),
        playStoreInstalled: Boolean(appsRes?.playStoreInstalled)
      });
      if (bootRes) setBootInfo(bootRes);
    } catch (err) {
      setError(err?.message || 'Could not query virtual Android apps.');
    } finally {
      setAppsLoading(false);
    }
  };

  useEffect(() => {
    if (entryPage === 'gamecenter') {
      setVirtualTab('gamecenter');
    } else if (entryPage === 'virtual' && virtualTab === 'gamecenter') {
      setVirtualTab('device');
    }
  }, [entryPage]);

  useEffect(() => {
    if (active && isRunning && selectedInstance?.id) {
      refreshVirtualApps(selectedInstance.id);
    } else {
      setVirtualApps([]);
      setAppsMeta({ adbReady: false, playStoreInstalled: false });
      setBootInfo(null);
      if (!isRunning) setActiveGame(null);
    }
  }, [active, isRunning, selectedInstance?.id]);

  // Poll boot/apps automatically while waiting for ADB authorization after Start
  useEffect(() => {
    if (!active || !isRunning || !selectedInstance?.id || appsMeta.adbReady) return undefined;
    const timer = setInterval(() => {
      refreshVirtualApps(selectedInstance.id);
    }, 4000);
    return () => clearInterval(timer);
  }, [active, isRunning, selectedInstance?.id, appsMeta.adbReady]);

  const filteredGameCenterApps = useMemo(
    () => filterGameCenterApps(virtualApps, { search: gameSearch, category: gameCategory }),
    [virtualApps, gameSearch, gameCategory]
  );

  const goToPlayerWorkspace = () => {
    setVirtualTab('device');
    if (typeof onNavigatePage === 'function' && entryPage !== 'virtual') {
      onNavigatePage('virtual');
    }
  };

  const goToGameCenter = () => {
    setVirtualTab('gamecenter');
    if (typeof onNavigatePage === 'function' && entryPage !== 'gamecenter') {
      onNavigatePage('gamecenter');
    }
  };

  const handleOpenPlayStore = async () => {
    if (!selectedInstance || !virtualApi) return;
    setBusyAction('playstore');
    setError('');
    try {
      await virtualApi.openPlayStore(selectedInstance.id);
      setActiveGame({ packageName: 'com.android.vending', name: 'Google Play Store', iconDataUrl: '' });
      setNotice('Opened Google Play Store in Player Workspace.');
      goToPlayerWorkspace();
    } catch (err) {
      setError(err?.message || 'Could not launch Google Play Store via ADB. You can open it directly on the Android screen.');
    } finally {
      setBusyAction('');
    }
  };

  const handleLaunchVirtualApp = async appOrPkg => {
    if (!selectedInstance || !virtualApi) return;
    const pkg = typeof appOrPkg === 'string' ? appOrPkg : appOrPkg?.packageName;
    if (!pkg) return;
    const appObj = (typeof appOrPkg === 'object' && appOrPkg) || virtualApps.find(a => a.packageName === pkg);
    const displayName = appObj?.name || pkg;

    setBusyAction(`launch:${pkg}`);
    setError('');
    try {
      await virtualApi.launchApp(selectedInstance.id, pkg);
      const sel = resolveLaunchProfileSelection(pkg, profiles, {
        currentProfile: activeProfile,
        manualOverrides: manualOverridesRef.current
      });
      if (sel.profileId !== undefined && sel.profileId !== '') {
        setActiveProfileId(sel.profileId);
      }
      setKeymapMode(sel.mode);
      setActiveGame({
        packageName: pkg,
        name: displayName,
        iconDataUrl: appObj?.iconDataUrl || ''
      });
      setNotice(`Playing ${displayName}${sel.profile ? ` · Controls: ${sel.profile.name}` : ''}`);
      goToPlayerWorkspace();
    } catch (err) {
      const msg = err?.message || `Could not launch ${displayName}.`;
      if (/screen is locked/i.test(msg)) {
        const sel = resolveLaunchProfileSelection(pkg, profiles, {
          currentProfile: activeProfile,
          manualOverrides: manualOverridesRef.current
        });
        if (sel.profileId !== undefined && sel.profileId !== '') {
          setActiveProfileId(sel.profileId);
        }
        setKeymapMode('off');
        setActiveGame({
          packageName: pkg,
          name: displayName,
          iconDataUrl: appObj?.iconDataUrl || ''
        });
        setNotice(`Android screen is locked — unlock your device below, then play ${displayName}.`);
        goToPlayerWorkspace();
      } else {
        setError(msg);
      }
    } finally {
      setBusyAction('');
    }
  };

  // Isolated KeymapRuntime instance for Virtual Android only
  useEffect(() => {
    if (!virtualApi) return undefined;
    const adapter = createVirtualKeymapApi(virtualApi);
    const runtime = new KeymapRuntime({
      api: adapter,
      getSerial: () => stateRef.current.instanceId,
      getScreenSize: () => {
        const canvas = canvasRef.current;
        if (canvas?.width && canvas?.height) {
          return { width: canvas.width, height: canvas.height };
        }
        return null;
      },
      getProfile: () => stateRef.current.profile,
      getLegacyFallback: () => false,
      getPointerLockElement: () => wrapRef.current,
      onActiveChange: ids => setActiveControlIds(ids),
      onAimLockChange: locked => setAimLocked(locked),
      onError: msg => setError(msg)
    });
    runtimeRef.current = runtime;

    const onPointerLockChange = () => {
      if (stateRef.current.active) runtime.handlePointerLockChange();
    };
    const onBlur = () => {
      runtime.releaseAll();
      if (stateRef.current.instanceId) {
        virtualApi.touchReleaseAll?.(stateRef.current.instanceId).catch(() => {});
      }
    };
    const onWindowMouseUp = event => {
      if (stateRef.current.active && stateRef.current.mode === 'play') {
        runtime.handleMouseUp(event);
      }
    };
    const onWindowKeyUp = event => {
      if (stateRef.current.active && stateRef.current.mode === 'play') {
        runtime.handleKeyUp(event);
      }
    };
    const onWindowMouseMove = event => {
      if (
        stateRef.current.active &&
        stateRef.current.mode === 'play' &&
        ((runtime.freeLookState?.active || runtime.skillStates?.size > 0)) &&
        !document.pointerLockElement &&
        !wrapRef.current?.contains(event.target)
      ) {
        runtime.handleMouseMove(event);
      }
    };

    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('keyup', onWindowKeyUp);
    window.addEventListener('mousemove', onWindowMouseMove);

    const gamepadCtrl = new VirtualGamepadController({
      api: adapter,
      getSerial: () => (stateRef.current.active && stateRef.current.isRunning && stateRef.current.mode === 'play'
        ? stateRef.current.instanceId
        : ''),
      getScreenSize: () => {
        const canvas = canvasRef.current;
        if (canvas?.width && canvas?.height) {
          return { width: canvas.width, height: canvas.height };
        }
        return null;
      },
      getProfile: () => stateRef.current.profile,
      onStatusChange: status => setGamepadStatus(status),
      onError: msg => setError(msg)
    });
    gamepadRef.current = gamepadCtrl;

    return () => {
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('mousemove', onWindowMouseMove);
      gamepadCtrl.stop();
      gamepadRef.current = null;
      runtime.releaseAll();
    };
  }, [virtualApi]);

  // Activate isolated HTML5 Gamepad listener/polling only while Virtual view is active
  useEffect(() => {
    const gp = gamepadRef.current;
    if (!gp) return undefined;
    if (active) {
      gp.start();
    } else {
      gp.stop();
    }
    return () => {
      gp.stop();
    };
  }, [active, virtualApi]);

  // Release all virtual touches when leaving Virtual view, stopping emulator, or exiting play mode
  useEffect(() => {
    if (!active || !isRunning || keymapMode !== 'play') {
      runtimeRef.current?.releaseAll();
      gamepadRef.current?.releaseAll();
      if (selectedInstance?.id && isRunning) {
        virtualApi?.touchReleaseAll?.(selectedInstance.id).catch(() => {});
      }
    }
  }, [active, isRunning, keymapMode, selectedInstance?.id]);

  // Bounded frame subscription lifecycle (H.264 preferred + automatic ADB-ready upgrade + RGBA8888 fallback)
  useEffect(() => {
    if (!active || !isRunning || !selectedInstance?.id || !virtualApi?.onFramePacket) {
      setFrameInfo({
        width: 0,
        height: 0,
        emulatorFps: 0,
        receivedFps: 0,
        decodedFps: 0,
        renderedFps: 0,
        droppedFrames: 0,
        deliveryDelayMs: 0,
        decodeDelayMs: 0,
        renderDelayMs: 0,
        inputLatencyMs: 0,
        rendererBackend: 'webgl2',
        hwAccelMode: 'prefer-hardware',
        activeTransport: 'stopped',
        streamStatus: 'stopped',
        streamError: '',
        hasFrame: false
      });
      return undefined;
    }

    let mounted = true;
    const instanceId = selectedInstance.id;
    let gotFirstFrame = false;
    let retryTimer = null;
    let h264UpgradeTimer = null;
    const renderedTimestamps = [];
    let renderer = null;
    let h264Decoder = null;
    let unsubH264 = null;
    let unsubH264Status = null;
    let usingH264 = false;
    let rgbaRunning = false;
    let lastCommittedDims = '';
    metricsCommitAtRef.current = 0;

    const qualityCfg = VIRTUAL_QUALITY_MODES[qualityMode] || VIRTUAL_QUALITY_MODES.high;
    const effectiveFps = targetFpsMode === 'auto'
      ? Math.min(120, Math.max(60, Number(monitorHz) || 60))
      : Number(targetFpsMode);

    const commitMetricsThrottled = (nextInfo, force = false) => {
      if (!mounted) return;
      const nowPerf = performance.now();
      const dimsKey = `${nextInfo.width}x${nextInfo.height}:${nextInfo.activeTransport}`;
      if (force || dimsKey !== lastCommittedDims || nowPerf - metricsCommitAtRef.current >= 250) {
        lastCommittedDims = dimsKey;
        metricsCommitAtRef.current = nowPerf;
        setFrameInfo(nextInfo);
      }
    };

    const consumeInputLatency = () => {
      if (!lastInputPerfRef.current) return null;
      const delta = performance.now() - lastInputPerfRef.current;
      lastInputPerfRef.current = 0;
      if (delta >= 0 && delta < 1500) {
        return Math.round(delta * 10) / 10;
      }
      return null;
    };

    setFrameInfo({
      width: 0,
      height: 0,
      emulatorFps: 0,
      receivedFps: 0,
      decodedFps: 0,
      renderedFps: 0,
      droppedFrames: 0,
      deliveryDelayMs: 0,
      decodeDelayMs: 0,
      renderDelayMs: 0,
      inputLatencyMs: 0,
      rendererBackend: 'webgl2',
      hwAccelMode: 'prefer-hardware',
      activeTransport: 'connecting',
      streamStatus: 'connecting',
      streamError: '',
      hasFrame: false
    });

    const drawLatest = () => {
      drawRafRef.current = 0;
      const packet = pendingFrameRef.current;
      pendingFrameRef.current = null;
      if (!mounted || !packet || !canvasRef.current) return;

      const tRenderStart = performance.now();
      const canvas = canvasRef.current;
      if (!renderer) {
        renderer = createVirtualFrameRenderer(canvas);
      }
      renderer.draw(packet);

      const renderDelayMs = Math.round((performance.now() - tRenderStart) * 10) / 10;
      const now = Date.now();
      renderedTimestamps.push(now);
      while (renderedTimestamps.length && now - renderedTimestamps[0] > 1000) {
        renderedTimestamps.shift();
      }
      const deliveryDelayMs = packet.emittedAtMs ? Math.max(0, now - packet.emittedAtMs) : 0;
      const measuredInputMs = consumeInputLatency();

      setFrameInfo(prev => {
        const nextInfo = {
          width: packet.width,
          height: packet.height,
          emulatorFps: packet.emulatorFps || 0,
          receivedFps: packet.fps || 0,
          decodedFps: packet.fps || 0,
          renderedFps: renderedTimestamps.length,
          droppedFrames: packet.droppedFrames || 0,
          deliveryDelayMs,
          decodeDelayMs: 0,
          renderDelayMs,
          inputLatencyMs: measuredInputMs !== null ? measuredInputMs : prev.inputLatencyMs,
          rendererBackend: renderer.backend,
          hwAccelMode: 'n/a (rgba)',
          activeTransport: 'rgba8888',
          streamStatus: 'streaming',
          streamError: prev.streamError || '',
          hasFrame: true
        };
        const nowPerf = performance.now();
        const dimsKey = `${nextInfo.width}x${nextInfo.height}:rgba8888`;
        if (dimsKey !== lastCommittedDims || nowPerf - metricsCommitAtRef.current >= 250) {
          lastCommittedDims = dimsKey;
          metricsCommitAtRef.current = nowPerf;
          return nextInfo;
        }
        return prev;
      });
    };

    const unsub = virtualApi.onFramePacket(packet => {
      if (!mounted || usingH264 || packet?.instanceId !== instanceId) return;
      gotFirstFrame = true;
      if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
      }
      pendingFrameRef.current = packet;
      if (!drawRafRef.current) {
        drawRafRef.current = requestAnimationFrame(drawLatest);
      }
    });

    const resCfg = VIRTUAL_RESOLUTION_MODES[resolutionMode] || VIRTUAL_RESOLUTION_MODES['720p'];
    const stopRgbaStream = () => {
      if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
      }
      if (rgbaRunning) {
        rgbaRunning = false;
        virtualApi.frameStop(instanceId).catch(() => {});
      }
    };

    const startRgbaFallback = () => {
      if (rgbaRunning) return;
      rgbaRunning = true;
      const startStream = () => {
        virtualApi.frameStart(instanceId, {
          format: 'RGBA8888',
          width: resCfg.width,
          height: resCfg.height
        }).catch(() => {});
      };
      startStream();
      retryTimer = setInterval(() => {
        if (!mounted || gotFirstFrame || usingH264) {
          clearInterval(retryTimer);
          retryTimer = null;
          return;
        }
        startStream();
      }, 2000);
    };

    const activateH264Session = async () => {
      if (
        !mounted ||
        usingH264 ||
        (transportMode !== 'h264' && transportMode !== 'auto') ||
        !virtualApi.h264Start ||
        !virtualApi.onH264Packet ||
        typeof VideoDecoder === 'undefined' ||
        !canvasRef.current
      ) {
        return { started: false, reason: 'unavailable' };
      }

      const res = await virtualApi.h264Start(instanceId, {
        maxFps: effectiveFps,
        maxSize: resCfg.height || 0,
        bitRate: qualityCfg.bitRate
      });
      if (!mounted || !res?.started) {
        return res || { started: false, reason: 'start_failed' };
      }

      usingH264 = true;
      stopRgbaStream();
      if (h264UpgradeTimer) {
        clearInterval(h264UpgradeTimer);
        h264UpgradeTimer = null;
      }
      if (renderer) {
        renderer.dispose?.();
        renderer = null;
      }

      h264Decoder = createVirtualH264Decoder({
        canvas: canvasRef.current,
        onMetrics: m => {
          if (!mounted) return;
          const measuredInputMs = consumeInputLatency();
          setFrameInfo(prev => {
            const nextInfo = {
              width: m.width,
              height: m.height,
              emulatorFps: m.receivedFps,
              receivedFps: m.receivedFps,
              decodedFps: m.decodedFps,
              renderedFps: m.renderedFps,
              droppedFrames: m.droppedFrames,
              deliveryDelayMs: m.deliveryDelayMs || 0,
              decodeDelayMs: m.decodeDelayMs || 0,
              renderDelayMs: m.renderDelayMs,
              inputLatencyMs: measuredInputMs !== null ? measuredInputMs : prev.inputLatencyMs,
              rendererBackend: m.rendererBackend,
              hwAccelMode: m.hwAccelMode || 'prefer-hardware',
              activeTransport: 'h264',
              streamStatus: 'streaming',
              streamError: '',
              hasFrame: true
            };
            const nowPerf = performance.now();
            const dimsKey = `${nextInfo.width}x${nextInfo.height}:h264`;
            if (dimsKey !== lastCommittedDims || nowPerf - metricsCommitAtRef.current >= 250) {
              lastCommittedDims = dimsKey;
              metricsCommitAtRef.current = nowPerf;
              return nextInfo;
            }
            return prev;
          });
        },
        onError: (errMsg, meta) => {
          if (!mounted) return;
          if (meta?.recoverable) {
            setFrameInfo(prev => ({
              ...prev,
              streamError: `Decoder recovering: ${errMsg}`
            }));
            return;
          }
          setFrameInfo(prev => ({ ...prev, streamError: errMsg || 'H.264 decoder failed.' }));
          if (transportMode !== 'auto') return;
          usingH264 = false;
          h264Decoder?.dispose?.();
          h264Decoder = null;
          unsubH264?.();
          unsubH264 = null;
          unsubH264Status?.();
          unsubH264Status = null;
          virtualApi.h264Stop?.(instanceId).catch(() => {});
          startRgbaFallback();
        }
      });

      unsubH264 = virtualApi.onH264Packet(pkt => {
        if (mounted && usingH264 && pkt?.instanceId === instanceId) {
          h264Decoder?.pushPacket(pkt);
        }
      });
      if (virtualApi.onH264Status) {
        unsubH264Status = virtualApi.onH264Status(st => {
          if (!mounted || !usingH264 || st?.instanceId !== instanceId) return;
          if (st.status === 'error') {
            setFrameInfo(prev => ({ ...prev, streamError: st.reason || 'H.264 stream interrupted.' }));
            if (transportMode === 'auto') {
              usingH264 = false;
              h264Decoder?.dispose?.();
              h264Decoder = null;
              unsubH264?.();
              unsubH264 = null;
              startRgbaFallback();
            }
          }
        });
      }
      return res;
    };

    const tryH264WithUpgrade = async () => {
      try {
        const res = await activateH264Session();
        if (mounted && res?.started) return;
        if (mounted && transportMode === 'h264') {
          setFrameInfo(prev => ({
            ...prev,
            streamStatus: 'error',
            streamError: res?.message || 'H.264 could not start (waiting for ADB authorization).'
          }));
        }
      } catch (err) {
        if (mounted && transportMode === 'h264') {
          setFrameInfo(prev => ({ ...prev, streamStatus: 'error', streamError: err?.message || 'H.264 start failed.' }));
        }
      }

      if (mounted && transportMode !== 'h264') {
        startRgbaFallback();
      }
      if (mounted && (transportMode === 'auto' || transportMode === 'h264') && !usingH264) {
        let attempts = 0;
        h264UpgradeTimer = setInterval(async () => {
          if (!mounted || usingH264 || attempts >= 24) {
            clearInterval(h264UpgradeTimer);
            h264UpgradeTimer = null;
            return;
          }
          attempts += 1;
          try {
            const upg = await activateH264Session();
            if (upg?.started && h264UpgradeTimer) {
              clearInterval(h264UpgradeTimer);
              h264UpgradeTimer = null;
            }
          } catch {
            /* keep trying while emulator finishes ADB authorization */
          }
        }, 2500);
      }
    };

    tryH264WithUpgrade();

    return () => {
      mounted = false;
      if (retryTimer) clearInterval(retryTimer);
      if (h264UpgradeTimer) clearInterval(h264UpgradeTimer);
      unsub?.();
      unsubH264?.();
      unsubH264Status?.();
      h264Decoder?.dispose?.();
      h264Decoder = null;
      if (drawRafRef.current) {
        cancelAnimationFrame(drawRafRef.current);
        drawRafRef.current = 0;
      }
      pendingFrameRef.current = null;
      renderer?.dispose?.();
      renderer = null;
      virtualApi.h264Stop?.(instanceId).catch(() => {});
      virtualApi.frameStop(instanceId).catch(() => {});
    };
  }, [active, isRunning, selectedInstance?.id, selectedInstance?.pid, sessionNonce, resolutionMode, targetFpsMode, transportMode, qualityMode, monitorHz]);

  // Isolated Virtual Android gRPC PCM Audio lifecycle
  useEffect(() => {
    if (!active || !isRunning || !selectedInstance?.id || !audioEnabled || !virtualApi?.audioStart) {
      virtualAudioRef.current?.dispose();
      virtualAudioRef.current = null;
      setAudioStatus({ status: audioEnabled ? 'stopped' : 'disabled', sampleRate: 48000, channels: 2, latencyMs: 0, reason: '' });
      return undefined;
    }

    let mounted = true;
    const instanceId = selectedInstance.id;
    let audioStreaming = false;
    let audioRetryTimer = null;
    let retryCount = 0;
    const engine = new StreamAudioEngine();
    engine.setMuted(audioMuted);
    virtualAudioRef.current = engine;
    let lastAudioCommit = 0;

    setAudioStatus({ status: 'connecting', sampleRate: 48000, channels: 2, latencyMs: 0, reason: '' });

    const attemptAudioStart = () => {
      if (!mounted || audioStreaming) return;
      virtualApi.audioStart(instanceId, {
        samplingRate: 48000,
        channels: 'Stereo',
        format: 'AUD_FMT_S16'
      }).then(res => {
        if (mounted && res && !res.started) {
          setAudioStatus(prev => ({
            ...prev,
            status: res.reason || 'unavailable',
            reason: res.message || 'Audio unavailable'
          }));
        }
      }).catch(err => {
        if (mounted) {
          setAudioStatus(prev => ({ ...prev, status: 'error', reason: err?.message || 'Audio start failed' }));
        }
      });
    };

    const unsubAudio = virtualApi.onAudioPacket?.(pkt => {
      if (!mounted || pkt?.instanceId !== instanceId || !pkt?.data) return;
      audioStreaming = true;
      if (audioRetryTimer) {
        clearInterval(audioRetryTimer);
        audioRetryTimer = null;
      }
      engine.pushPcm(pkt.data, { sampleRate: pkt.sampleRate || 48000, channels: pkt.channels || 2 });
      const now = performance.now();
      if (now - lastAudioCommit >= 500) {
        lastAudioCommit = now;
        setAudioStatus({
          status: 'streaming',
          sampleRate: pkt.sampleRate || 48000,
          channels: pkt.channels || 2,
          latencyMs: engine.getLatencyMs(),
          reason: ''
        });
      }
    });

    const unsubStatus = virtualApi.onAudioStatus?.(st => {
      if (!mounted || st?.instanceId !== instanceId) return;
      if (st.status === 'streaming') audioStreaming = true;
      if (st.status === 'unsupported' && audioRetryTimer) {
        clearInterval(audioRetryTimer);
        audioRetryTimer = null;
      }
      setAudioStatus(prev => ({
        ...prev,
        status: st.status || prev.status,
        sampleRate: st.sampleRate || prev.sampleRate,
        channels: st.channels || prev.channels,
        reason: st.reason || ''
      }));
    });

    attemptAudioStart();
    audioRetryTimer = setInterval(() => {
      if (!mounted || audioStreaming || retryCount >= 18) {
        clearInterval(audioRetryTimer);
        audioRetryTimer = null;
        return;
      }
      retryCount += 1;
      attemptAudioStart();
    }, 2500);

    return () => {
      mounted = false;
      if (audioRetryTimer) clearInterval(audioRetryTimer);
      unsubAudio?.();
      unsubStatus?.();
      engine.dispose();
      if (virtualAudioRef.current === engine) {
        virtualAudioRef.current = null;
      }
      virtualApi.audioStop?.(instanceId).catch(() => {});
    };
  }, [active, isRunning, selectedInstance?.id, selectedInstance?.pid, sessionNonce, audioEnabled]);

  useEffect(() => {
    virtualAudioRef.current?.setMuted(audioMuted);
  }, [audioMuted]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setFullscreen(document.fullscreenElement === stageRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === stageRef.current) {
        await document.exitFullscreen();
      } else if (stageRef.current?.requestFullscreen) {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      /* ignore fullscreen error */
    }
  };

  const handleCreate = async event => {
    event.preventDefault();
    if (!virtualApi) return;
    const validationError = validateInstanceFormInput(createForm);
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusyAction('create');
    setError('');
    try {
      const res = await virtualApi.create(createForm);
      if (res?.instance) {
        setSelectedId(res.instance.id);
        setShowCreate(false);
        setNotice(`Created virtual device "${res.instance.name}".`);
        await refreshInstances();
      }
    } catch (err) {
      setError(err?.message || 'Could not create virtual device.');
    } finally {
      setBusyAction('');
    }
  };

  const handleStartInstance = async (target = selectedInstance) => {
    if (!target || !virtualApi) return;
    setBusyAction(`start:${target.id}`);
    setError('');
    try {
      await virtualApi.start(target.id, { headless: true, gpuMode: target.gpuMode || 'auto' });
      if (target.id === selectedInstance?.id) setSessionNonce(n => n + 1);
      setNotice(`Started ${target.name}.`);
      await refreshInstances();
    } catch (err) {
      setError(err?.message || 'Could not start virtual device.');
    } finally {
      setBusyAction('');
    }
  };

  const handleStopInstance = async (target = selectedInstance) => {
    if (!target || !virtualApi) return;
    setBusyAction(`stop:${target.id}`);
    setError('');
    try {
      if (target.id === selectedInstance?.id) runtimeRef.current?.releaseAll();
      await virtualApi.frameStop(target.id).catch(() => {});
      await virtualApi.stop(target.id, {});
      if (target.id === selectedInstance?.id) setSessionNonce(n => n + 1);
      setNotice(`Stopped ${target.name}.`);
      await refreshInstances();
    } catch (err) {
      setError(err?.message || 'Could not stop virtual device.');
    } finally {
      setBusyAction('');
    }
  };

  const handleRestartInstance = async (target = selectedInstance) => {
    if (!target || !virtualApi) return;
    setBusyAction(`restart:${target.id}`);
    setError('');
    if (target.id === selectedInstance?.id) {
      setFrameInfo({
        width: 0,
        height: 0,
        receivedFps: 0,
        renderedFps: 0,
        droppedFrames: 0,
        deliveryDelayMs: 0,
        renderDelayMs: 0,
        streamStatus: 'connecting',
        hasFrame: false
      });
    }
    try {
      if (target.id === selectedInstance?.id) runtimeRef.current?.releaseAll();
      await virtualApi.frameStop(target.id).catch(() => {});
      await virtualApi.stop(target.id, {});
      await refreshInstances();
      await virtualApi.start(target.id, { headless: true, gpuMode: target.gpuMode || 'auto' });
      if (target.id === selectedInstance?.id) setSessionNonce(n => n + 1);
      setNotice(`Restarted ${target.name}.`);
      await refreshInstances();
    } catch (err) {
      setError(err?.message || 'Could not restart virtual device.');
    } finally {
      setBusyAction('');
    }
  };

  const handleStart = () => handleStartInstance(selectedInstance);
  const handleStop = () => handleStopInstance(selectedInstance);
  const handleRestart = () => handleRestartInstance(selectedInstance);

  const handleOpenSettings = inst => {
    if (!inst) return;
    if (inst.source !== 'managed') {
      setError('Android Studio AVDs are protected and cannot be modified.');
      return;
    }
    setEditingInstance(inst);
    setEditForm({
      name: inst.name || '',
      cpuCores: inst.cpuCores || 4,
      ramMb: inst.ramMb || 4096,
      width: inst.width || 1080,
      height: inst.height || 2400,
      dpi: inst.dpi || 420,
      gpuMode: inst.gpuMode || 'auto'
    });
    setError('');
  };

  const handleSaveSettings = async event => {
    event.preventDefault();
    if (!editingInstance || !virtualApi?.update) return;
    if (editingInstance.state === 'running') {
      setError(`"${editingInstance.name}" is running. Stop or restart it before applying settings.`);
      return;
    }
    const validationError = validateInstanceFormInput(editForm);
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusyAction(`update:${editingInstance.id}`);
    setError('');
    try {
      const res = await virtualApi.update(editingInstance.id, editForm);
      setEditingInstance(null);
      setNotice(`Saved settings for "${res?.instance?.name || editForm.name}".`);
      await refreshInstances();
    } catch (err) {
      setError(err?.message || 'Could not update instance settings.');
    } finally {
      setBusyAction('');
    }
  };

  const handleCloneInstance = async inst => {
    if (!inst || !virtualApi?.clone) return;
    if (inst.source !== 'managed') {
      setError('Android Studio AVDs are protected and cannot be cloned.');
      return;
    }
    if (inst.state === 'running') {
      setError(`Stop "${inst.name}" before cloning.`);
      return;
    }
    setBusyAction(`clone:${inst.id}`);
    setError('');
    try {
      const res = await virtualApi.clone(inst.id, {});
      if (res?.instance) {
        setNotice(`Cloned "${inst.name}" -> "${res.instance.name}".`);
        await refreshInstances();
      }
    } catch (err) {
      setError(err?.message || `Could not clone "${inst.name}".`);
    } finally {
      setBusyAction('');
    }
  };

  const handleConfirmDelete = async () => {
    const inst = confirmDeleteInstance;
    if (!inst || !virtualApi?.delete) return;
    setBusyAction(`delete:${inst.id}`);
    setError('');
    try {
      await virtualApi.frameStop(inst.id).catch(() => {});
      await virtualApi.delete(inst.id, { confirmed: true });
      setConfirmDeleteInstance(null);
      if (editingInstance?.id === inst.id) setEditingInstance(null);
      setNotice(`Deleted instance "${inst.name}".`);
      const next = instances.filter(i => i.id !== inst.id);
      if (selectedId === inst.id) setSelectedId(next[0]?.id || '');
      await refreshInstances();
    } catch (err) {
      setError(err?.message || `Could not delete "${inst.name}".`);
    } finally {
      setBusyAction('');
    }
  };

  const handleInstallApk = async () => {
    if (!selectedInstance || !virtualApi) return;
    setBusyAction('install');
    setError('');
    try {
      const res = await virtualApi.install(selectedInstance.id);
      if (!res?.canceled) {
        setNotice(`Installed APK onto ${selectedInstance.name}.`);
      }
    } catch (err) {
      setError(err?.message || 'APK installation failed.');
    } finally {
      setBusyAction('');
    }
  };

  const toCanvasCoords = (clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.width || !canvas.height) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.max(0, Math.min(canvas.width - 1, Math.round(((clientX - rect.left) / rect.width) * canvas.width))),
      y: Math.max(0, Math.min(canvas.height - 1, Math.round(((clientY - rect.top) / rect.height) * canvas.height)))
    };
  };

  const handleViewportPointerDown = event => {
    if (!active || !isRunning || !selectedInstance) return;
    event.currentTarget.focus();
    virtualAudioRef.current?.resume();
    lastInputPerfRef.current = performance.now();
    if (keymapMode === 'play' && runtimeRef.current?.isMouseEventMapped(event)) {
      event.preventDefault();
      return;
    }
    if (event.button !== 0 || keymapMode === 'edit') return;
    const pt = toCanvasCoords(event.clientX, event.clientY);
    if (!pt) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointerDownRef.current = pt;
    virtualApi?.touchDown(selectedInstance.id, 0, pt.x, pt.y).catch(() => {});
  };

  const handleViewportPointerMove = event => {
    if (!pointerDownRef.current || !active || !isRunning || !selectedInstance) return;
    const pt = toCanvasCoords(event.clientX, event.clientY);
    if (!pt) return;
    pointerDownRef.current = pt;
    virtualApi?.touchMove(selectedInstance.id, 0, pt.x, pt.y).catch(() => {});
  };

  const handleViewportPointerUp = event => {
    if (!pointerDownRef.current) return;
    const pt = toCanvasCoords(event.clientX, event.clientY) || pointerDownRef.current;
    pointerDownRef.current = null;
    if (selectedInstance) {
      virtualApi?.touchUp(selectedInstance.id, 0, pt.x, pt.y).catch(() => {});
    }
  };

  const handleViewportKeyDown = event => {
    if (!active || !isRunning || !selectedInstance) return;
    virtualAudioRef.current?.resume();
    if (!event.repeat) lastInputPerfRef.current = performance.now();
    if (keymapMode === 'play' && runtimeRef.current?.handleKeyDown(event)) return;
    if (event.altKey || event.metaKey) return;
    if (event.key.length === 1 && !event.ctrlKey) {
      event.preventDefault();
      virtualApi?.keyText(selectedInstance.id, event.key).catch(() => {});
      return;
    }
    const code = ANDROID_KEYCODE_MAP[event.code];
    if (code) {
      event.preventDefault();
      virtualApi?.keyEvent(selectedInstance.id, 0, code, event.code).catch(() => {});
    }
  };

  const handleViewportKeyUp = event => {
    if (!active || !isRunning || !selectedInstance) return;
    if (keymapMode === 'play' && runtimeRef.current?.handleKeyUp(event)) return;
    if (event.key.length === 1 && !event.ctrlKey && !event.altKey) return;
    const code = ANDROID_KEYCODE_MAP[event.code];
    if (code) {
      event.preventDefault();
      virtualApi?.keyEvent(selectedInstance.id, 1, code, event.code).catch(() => {});
    }
  };

  const handleSelectControlProfile = profileId => {
    setActiveProfileId(profileId);
    const chosen = profiles.find(p => p.id === profileId);
    const gamePkg = String(activeGame?.packageName || '').trim().toLowerCase();
    if (gamePkg && chosen) {
      const boundPkg = String(chosen.packageName || '').trim().toLowerCase();
      if (!boundPkg || boundPkg === gamePkg) {
        manualOverridesRef.current = { ...manualOverridesRef.current, [gamePkg]: profileId };
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem('unimobile.virtual.manualProfiles', JSON.stringify(manualOverridesRef.current));
          }
        } catch {
          /* ignore storage quota errors */
        }
      }
    }
  };

  const handleCalibrateGamepad = () => {
    const offsets = gamepadRef.current?.calibrateCurrentCenter();
    if (!offsets || !activeProfile || !onUpdateProfile) return;
    const baseGp = activeProfile.gamepad || createDefaultGamepadConfig();
    onUpdateProfile({
      ...activeProfile,
      gamepad: { ...baseGp, axisOffsets: offsets }
    });
    setNotice('Gamepad analog sticks calibrated to resting center.');
  };

  const handleRefreshGamepad = () => {
    const status = gamepadRef.current?.refresh();
    setNotice(status?.connected ? `Gamepad detected: ${status.id}` : 'No gamepad controller detected.');
  };

  // Profile / HUD editing handlers (reusing existing presets helpers)
  const handleAddControl = (type, x = 0.5, y = 0.5) => {
    if (!activeProfile || !onUpdateProfile) return;
    const ctrl = createControl(type, x, y);
    onUpdateProfile({ ...activeProfile, controls: [...(activeProfile.controls || []), ctrl] });
    setSelectedControlId(ctrl.id);
    setPlacementType('');
  };

  const handleMoveControl = (controlId, handleKind, x, y) => {
    if (!activeProfile || !onUpdateProfile) return;
    onUpdateProfile({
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
    if (!activeProfile || !onUpdateProfile) return;
    onUpdateProfile({
      ...activeProfile,
      controls: (activeProfile.controls || []).map(ctrl => (ctrl.id === controlId ? { ...ctrl, ...patch } : ctrl))
    });
  };

  const handleDeleteControl = controlId => {
    if (!activeProfile || !onUpdateProfile) return;
    onUpdateProfile({
      ...activeProfile,
      controls: (activeProfile.controls || []).filter(ctrl => ctrl.id !== controlId)
    });
    if (selectedControlId === controlId) setSelectedControlId('');
  };

  return (
    <section className="section" id="virtual-android">
      <div className="section-heading">
        <div>
          <h2>{virtualTab === 'gamecenter' ? 'UNI Mobile Game Center' : activeGame ? activeGame.name : 'UNI Mobile Player'}</h2>
          <p>
            {virtualTab === 'gamecenter'
              ? 'Launch Android games, browse Google Play Store, and manage your virtual library'
              : activeGame
                ? `Playing ${activeGame.name}${activeProfile ? ` · Profile: ${activeProfile.name}` : ''}`
                : 'Dedicated virtual Android gaming workspace'}
          </p>
        </div>

        <div className="heading-actions">
          {virtualTab !== 'gamecenter' && (
            <button type="button" className="secondary-btn" onClick={goToGameCenter}>
              <ArrowLeft size={14} />
              Back to Game Center
            </button>
          )}

          <select
            className="mirror-select"
            value={selectedInstance?.id || ''}
            onChange={e => setSelectedId(e.target.value)}
            aria-label="Virtual Android instance"
          >
            {!instances.length && <option value="">No virtual instances</option>}
            {instances.map(inst => (
              <option key={inst.id} value={inst.id}>
                {inst.name}{inst.source === 'android-studio' ? ' [Android Studio]' : ''} ({inst.state})
              </option>
            ))}
          </select>

          <button type="button" className="secondary-btn" onClick={() => setShowCreate(v => !v)}>
            <Plus size={14} />
            Create
          </button>

          <button type="button" className="secondary-btn" onClick={refreshInstances} disabled={loading} title="Refresh instances">
            <RefreshCw size={14} />
          </button>

          {!isRunning ? (
            <button
              type="button"
              className="primary-btn"
              disabled={!selectedInstance || Boolean(busyAction)}
              onClick={handleStart}
            >
              <Play size={14} />
              {busyAction === 'start' ? 'Starting…' : 'Start'}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="secondary-btn"
                disabled={Boolean(busyAction)}
                onClick={handleRestart}
              >
                <RotateCw size={14} />
                Restart
              </button>
              <button
                type="button"
                className="secondary-btn"
                disabled={Boolean(busyAction)}
                onClick={handleStop}
              >
                <Square size={14} />
                Stop
              </button>
            </>
          )}
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {notice && !error && <div className="notice-banner">{notice}</div>}

      <div className="km-mode-tabs" role="tablist" aria-label="Virtual Android sections" style={{ marginBottom: 14 }}>
        <button type="button" className={`km-mode-btn ${virtualTab === 'gamecenter' ? 'active' : ''}`} onClick={() => { goToGameCenter(); refreshVirtualApps(); }}>
          <LayoutGrid size={13} />
          Game Center ({virtualApps.length})
        </button>
        <button type="button" className={`km-mode-btn ${virtualTab === 'device' ? 'active' : ''}`} onClick={goToPlayerWorkspace}>
          <Monitor size={13} />
          Player Workspace
        </button>
        <button type="button" className={`km-mode-btn ${virtualTab === 'instances' ? 'active' : ''}`} onClick={() => setVirtualTab('instances')}>
          <Layers3 size={13} />
          Multi-Instance ({instances.length})
        </button>
        <button type="button" className={`km-mode-btn ${virtualTab === 'playstore' ? 'active' : ''}`} onClick={() => { setVirtualTab('playstore'); refreshVirtualApps(); }}>
          <ShoppingBag size={13} />
          Google Play Store
        </button>
        <button type="button" className={`km-mode-btn ${virtualTab === 'controls' ? 'active' : ''}`} onClick={() => setVirtualTab('controls')}>
          <Gamepad2 size={13} />
          Game Controls
        </button>
        <button type="button" className={`km-mode-btn ${virtualTab === 'performance' ? 'active' : ''}`} onClick={() => { setVirtualTab('performance'); refreshVirtualApps(); }}>
          <Activity size={13} />
          Advanced
        </button>
      </div>

      {virtualTab === 'gamecenter' && (
        <div style={{ display: 'grid', gap: 14, marginBottom: 14 }}>
          <div className="panel-card" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, flex: 1 }}>
              <div style={{ position: 'relative', minWidth: 220, flex: '1 1 240px', maxWidth: 360 }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
                <input
                  className="km-input"
                  style={{ width: '100%', paddingLeft: 32 }}
                  placeholder="Search games or packages…"
                  value={gameSearch}
                  onChange={e => setGameSearch(e.target.value)}
                  aria-label="Search games"
                />
              </div>

              <div className="km-mode-tabs" role="group" aria-label="Game categories">
                {['All', 'Games', 'Apps'].map(cat => (
                  <button
                    key={cat}
                    type="button"
                    className={`km-mode-btn ${gameCategory === cat ? 'active' : ''}`}
                    onClick={() => setGameCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="primary-btn"
                disabled={!isRunning || Boolean(busyAction)}
                onClick={handleOpenPlayStore}
              >
                <ShoppingBag size={14} />
                {busyAction === 'playstore' ? 'Opening…' : 'Google Play Store'}
              </button>
              <button
                type="button"
                className="secondary-btn"
                disabled={!isRunning || busyAction === 'install'}
                onClick={handleInstallApk}
              >
                <PackagePlus size={14} />
                {busyAction === 'install' ? 'Installing…' : 'Install APK'}
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => refreshVirtualApps()}
                disabled={!isRunning || appsLoading}
              >
                <RefreshCw size={14} />
                {appsLoading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          </div>

          {!isRunning ? (
            <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0 }}>Start {selectedInstance?.name || 'Virtual Android'} to Play</h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                  Your installed Android games, icons, and Google Play Store will load as soon as Android is ready.
                </p>
              </div>
              <button
                type="button"
                className="primary-btn"
                disabled={!selectedInstance || Boolean(busyAction)}
                onClick={handleStart}
              >
                <Play size={14} />
                {busyAction === 'start' ? 'Starting…' : 'Start Virtual Engine'}
              </button>
            </div>
          ) : !appsMeta.adbReady ? (
            <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0 }}>Loading Android Game Library…</h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                  Virtual Android is booting. Games will appear automatically once initialization completes.
                </p>
              </div>
              <button type="button" className="secondary-btn" onClick={goToPlayerWorkspace}>
                <Monitor size={14} />
                View Screen
              </button>
            </div>
          ) : !filteredGameCenterApps.length ? (
            <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0 }}>No Matching Games Found</h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                  {virtualApps.length
                    ? 'Try clearing your search or switching category filter.'
                    : 'Install games from Google Play Store or load a local APK, then click Refresh.'}
                </p>
              </div>
              <button type="button" className="primary-btn" onClick={handleOpenPlayStore} disabled={Boolean(busyAction)}>
                <ShoppingBag size={14} />
                Open Play Store
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
              {filteredGameCenterApps.map(app => {
                const matchedProfile = findMatchingControlProfile(app.packageName, profiles);
                const launching = busyAction === `launch:${app.packageName}`;
                return (
                  <div
                    key={app.packageName}
                    className="panel-card"
                    data-game-package={app.packageName}
                    style={{ display: 'grid', gap: 12, padding: 14, alignContent: 'space-between' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      {app.iconDataUrl ? (
                        <img
                          src={app.iconDataUrl}
                          alt={app.name}
                          style={{ width: 52, height: 52, borderRadius: 12, objectFit: 'cover', flexShrink: 0, background: 'rgba(255,255,255,0.06)' }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 52,
                            height: 52,
                            borderRadius: 12,
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 700,
                            fontSize: 18,
                            flexShrink: 0,
                            background: 'linear-gradient(135deg, rgba(61,93,224,0.35), rgba(5,150,105,0.3))',
                            border: '1px solid rgba(255,255,255,0.12)'
                          }}
                        >
                          {(app.name || '?').slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {app.name}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {app.packageName}
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                          <span className="pill muted" style={{ fontSize: 10, padding: '2px 6px' }}>
                            {app.category || 'Apps'}
                          </span>
                          {matchedProfile && (
                            <span className="pill good" style={{ fontSize: 10, padding: '2px 6px' }}>
                              {matchedProfile.name}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="primary-btn"
                      style={{ width: '100%', justifyContent: 'center' }}
                      disabled={Boolean(busyAction)}
                      onClick={() => handleLaunchVirtualApp(app)}
                    >
                      <Play size={14} />
                      {launching ? 'Launching…' : 'Play'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {virtualTab === 'playstore' && (
        <div className="panel-card" style={{ marginBottom: 14, display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0 }}>Google Play Store</h3>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                Official Android Play Store (`com.android.vending`) inside your isolated Virtual Android VM. Sign in directly on the Android screen.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="secondary-btn" onClick={() => refreshVirtualApps()} disabled={!isRunning || appsLoading}>
                <RefreshCw size={14} />
                Check Status
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={!isRunning || Boolean(busyAction)}
                onClick={handleOpenPlayStore}
              >
                <ShoppingBag size={14} />
                {busyAction === 'playstore' ? 'Opening…' : 'Open Play Store'}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
            <span className={`pill ${selectedInstance?.playStoreEnabled ? 'good' : 'muted'}`}>
              {selectedInstance?.playStoreEnabled ? 'Play Store Image Configured' : 'Standard / Unconfigured Image'}
            </span>
            <span className={`pill ${appsMeta.playStoreInstalled ? 'good' : 'muted'}`}>
              {appsMeta.playStoreInstalled ? 'com.android.vending Detected' : appsMeta.adbReady ? 'Play Store Not Detected' : 'Waiting for Virtual ADB / Boot'}
            </span>
          </div>

          <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>
            If ADB is still initializing or unauthorized, switch to <strong>Virtual Device</strong> and click the Play Store icon directly on the Android screen. EmuDesk never stores your Google password or bypasses Play Integrity.
          </div>
        </div>
      )}

      {virtualTab === 'instances' && (
        <div style={{ display: 'grid', gap: 14, marginBottom: 14 }}>
          <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0 }}>Multi-Instance Manager</h3>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                Create, configure, clone, start, stop, and delete UNI Mobile instances. Android Studio AVDs remain read-only and protected.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="secondary-btn" onClick={refreshInstances} disabled={loading}>
                <RefreshCw size={14} />
                Refresh
              </button>
              <button type="button" className="primary-btn" onClick={() => setShowCreate(v => !v)}>
                <Plus size={14} />
                New Instance
              </button>
            </div>
          </div>

          {confirmDeleteInstance && (
            <div className="panel-card" role="alertdialog" aria-label="Confirm delete instance" style={{ borderColor: 'rgba(239,68,68,0.45)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>Delete &ldquo;{confirmDeleteInstance.name}&rdquo;?</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                  This permanently deletes only this UNI Mobile-managed AVD directory and metadata.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="secondary-btn" onClick={() => setConfirmDeleteInstance(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="primary-btn"
                  style={{ background: '#dc2626' }}
                  disabled={Boolean(busyAction)}
                  onClick={handleConfirmDelete}
                >
                  <Trash2 size={14} />
                  {busyAction === `delete:${confirmDeleteInstance.id}` ? 'Deleting…' : 'Confirm Delete'}
                </button>
              </div>
            </div>
          )}

          {editingInstance && (
            <form className="panel-card" onSubmit={handleSaveSettings} style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div>
                  <h4 style={{ margin: 0 }}>Edit Settings — {editingInstance.name}</h4>
                  {editingInstance.state === 'running' && (
                    <div style={{ fontSize: 12, color: '#f59e0b', marginTop: 3 }}>
                      Instance is currently running. Stop or restart it before applying settings.
                    </div>
                  )}
                </div>
                <button type="button" className="secondary-btn" onClick={() => setEditingInstance(null)}>
                  Close
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
                <div className="km-field">
                  <label>Instance name</label>
                  <input
                    className="km-input"
                    value={editForm.name}
                    onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                    required
                  />
                </div>
                <div className="km-field">
                  <label>CPU Cores (1–6)</label>
                  <input
                    className="km-input"
                    type="number"
                    min="1"
                    max="6"
                    style={{ width: 90 }}
                    value={editForm.cpuCores}
                    onChange={e => setEditForm(f => ({ ...f, cpuCores: Number(e.target.value) }))}
                  />
                </div>
                <div className="km-field">
                  <label>RAM (MB)</label>
                  <input
                    className="km-input"
                    type="number"
                    min="1024"
                    max="16384"
                    step="512"
                    style={{ width: 104 }}
                    value={editForm.ramMb}
                    onChange={e => setEditForm(f => ({ ...f, ramMb: Number(e.target.value) }))}
                  />
                </div>
                <div className="km-field">
                  <label>Resolution Preset</label>
                  <select
                    className="km-input"
                    value={`${editForm.width}x${editForm.height}`}
                    onChange={e => {
                      const preset = INSTANCE_RESOLUTION_PRESETS.find(p => `${p.width}x${p.height}` === e.target.value);
                      if (preset) setEditForm(f => ({ ...f, width: preset.width, height: preset.height, dpi: preset.dpi }));
                    }}
                  >
                    <option value={`${editForm.width}x${editForm.height}`}>
                      {INSTANCE_RESOLUTION_PRESETS.some(p => `${p.width}x${p.height}` === `${editForm.width}x${editForm.height}`)
                        ? INSTANCE_RESOLUTION_PRESETS.find(p => `${p.width}x${p.height}` === `${editForm.width}x${editForm.height}`).label
                        : `Custom (${editForm.width}×${editForm.height})`}
                    </option>
                    {INSTANCE_RESOLUTION_PRESETS.map(p => (
                      <option key={p.label} value={`${p.width}x${p.height}`}>{p.label}</option>
                    ))}
                  </select>
                </div>
                <div className="km-field">
                  <label>Width</label>
                  <input
                    className="km-input"
                    type="number"
                    min="480"
                    max="3840"
                    style={{ width: 84 }}
                    value={editForm.width}
                    onChange={e => setEditForm(f => ({ ...f, width: Number(e.target.value) }))}
                  />
                </div>
                <div className="km-field">
                  <label>Height</label>
                  <input
                    className="km-input"
                    type="number"
                    min="480"
                    max="3840"
                    style={{ width: 84 }}
                    value={editForm.height}
                    onChange={e => setEditForm(f => ({ ...f, height: Number(e.target.value) }))}
                  />
                </div>
                <div className="km-field">
                  <label>DPI</label>
                  <input
                    className="km-input"
                    type="number"
                    min="120"
                    max="640"
                    step="20"
                    style={{ width: 78 }}
                    value={editForm.dpi}
                    onChange={e => setEditForm(f => ({ ...f, dpi: Number(e.target.value) }))}
                  />
                </div>
                <div className="km-field">
                  <label>Graphics Renderer</label>
                  <select
                    className="km-input"
                    value={editForm.gpuMode}
                    onChange={e => setEditForm(f => ({ ...f, gpuMode: e.target.value }))}
                  >
                    <option value="auto">Auto</option>
                    <option value="angle">ANGLE</option>
                    <option value="swiftshader">SwiftShader</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={Boolean(busyAction) || editingInstance.state === 'running'}
                >
                  {busyAction === `update:${editingInstance.id}` ? 'Saving…' : 'Save Settings'}
                </button>
              </div>
            </form>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 12 }}>
            {instances.map(inst => {
              const instRunning = inst.state === 'running';
              const isManaged = inst.source !== 'android-studio';
              return (
                <div
                  key={inst.id}
                  className="panel-card"
                  data-instance-id={inst.id}
                  style={{ display: 'grid', gap: 12, padding: 14, alignContent: 'space-between' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {inst.name}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, wordBreak: 'break-all' }}>
                        Android API {inst.apiLevel} · {inst.systemImage || 'Metadata / unconfigured image'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <span className="pill muted" style={{ fontSize: 10 }}>
                        {isManaged ? 'UNI Mobile' : 'Android Studio'}
                      </span>
                      <span className={`pill ${instRunning ? 'good' : 'muted'}`} style={{ fontSize: 10 }}>
                        {instRunning ? 'Running' : 'Stopped'}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6, fontSize: 12, color: 'var(--muted)' }}>
                    <div><strong style={{ color: 'var(--text)' }}>{inst.width}×{inst.height}</strong> · {inst.dpi} DPI</div>
                    <div><strong style={{ color: 'var(--text)' }}>{inst.cpuCores} Cores</strong> · {inst.ramMb} MB RAM</div>
                    <div>Renderer: <strong style={{ color: 'var(--text)' }}>{GPU_RENDERER_LABELS[inst.gpuMode] || 'Auto'}</strong></div>
                    <div>{inst.playStoreEnabled ? 'Play Store Enabled' : 'Standard Image'}</div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    {!instRunning ? (
                      <button
                        type="button"
                        className="primary-btn"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleStartInstance(inst)}
                      >
                        <Play size={13} />
                        {busyAction === `start:${inst.id}` ? 'Starting…' : 'Start'}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={Boolean(busyAction)}
                          onClick={() => handleRestartInstance(inst)}
                        >
                          <RotateCw size={13} />
                          Restart
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={Boolean(busyAction)}
                          onClick={() => handleStopInstance(inst)}
                        >
                          <Square size={13} />
                          Stop
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => { setSelectedId(inst.id); goToPlayerWorkspace(); }}
                    >
                      <Monitor size={13} />
                      Open
                    </button>

                    {isManaged ? (
                      <>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={Boolean(busyAction)}
                          title={instRunning ? 'Stop or restart before editing settings' : 'Edit instance settings'}
                          onClick={() => handleOpenSettings(inst)}
                        >
                          <Settings2 size={13} />
                          Settings
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={Boolean(busyAction) || instRunning}
                          title={instRunning ? 'Stop instance before cloning' : 'Clone this managed instance'}
                          onClick={() => handleCloneInstance(inst)}
                        >
                          <Copy size={13} />
                          {busyAction === `clone:${inst.id}` ? 'Cloning…' : 'Clone'}
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={Boolean(busyAction)}
                          onClick={() => setConfirmDeleteInstance(inst)}
                        >
                          <Trash2 size={13} />
                          Delete
                        </button>
                      </>
                    ) : (
                      <span className="pill muted" style={{ fontSize: 10, marginLeft: 'auto' }}>
                        <Lock size={11} style={{ marginRight: 4 }} />
                        Protected AVD
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {virtualTab === 'controls' && (
        <div style={{ marginBottom: 14 }}>
          <GameControlsPanel
            embedded
            profiles={profiles}
            activeProfile={activeProfile}
            mode={keymapMode}
            setMode={setKeymapMode}
            overlayOpacity={overlayOpacity}
            setOverlayOpacity={setOverlayOpacity}
            hudScale={hudScale}
            setHudScale={setHudScale}
            legacyFallback={false}
            setLegacyFallback={() => {}}
            selectedControlId={selectedControlId}
            setSelectedControlId={setSelectedControlId}
            placementType={placementType}
            setPlacementType={setPlacementType}
            aimLocked={aimLocked}
            apps={virtualApps}
            onSelectProfile={handleSelectControlProfile}
            onSaveProfile={onSaveProfile}
            onCreateProfile={() => onSaveProfile?.(createBlankProfile(`Virtual Profile ${profiles.length + 1}`))}
            onDuplicateProfile={() => activeProfile && onSaveProfile?.({
              ...activeProfile,
              id: `profile-${Date.now().toString(36)}`,
              name: `${activeProfile.name} (Copy)`
            })}
            onDeleteProfile={() => activeProfile && onDeleteProfile?.(activeProfile.id)}
            onResetDefaults={onResetDefaults}
            onImportProfile={onImportProfile}
            onExportProfile={onExportProfile}
            onUpdateProfile={onUpdateProfile}
            onAddControl={handleAddControl}
            onUpdateControl={handleUpdateControl}
            onDeleteControl={handleDeleteControl}
            onJumpToMirror={() => setVirtualTab('device')}
            enableAdvancedControls
            gamepadStatus={gamepadStatus}
            onCalibrateGamepad={handleCalibrateGamepad}
            onRefreshGamepad={handleRefreshGamepad}
            activeGame={activeGame}
          />
        </div>
      )}

      {virtualTab === 'performance' && (
        <div className="panel-card" style={{ marginBottom: 14, display: 'grid', gap: 12 }}>
          <h3 style={{ margin: 0 }}>Advanced Diagnostics &amp; Emulator Internals</h3>
          {selectedInstance && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12, color: 'var(--muted)' }}>
              <span>AVD: <strong style={{ color: 'var(--text)' }}>{selectedInstance.avdName || selectedInstance.name}</strong></span>
              <span>Source: <strong style={{ color: 'var(--text)' }}>{selectedInstance.source === 'android-studio' ? 'Android Studio' : 'UNI Mobile'}</strong></span>
              <span>Serial: <strong style={{ color: 'var(--text)' }}>{selectedInstance.adbSerial || '—'}</strong></span>
              <span>Image: <strong style={{ color: 'var(--text)' }}>{selectedInstance.systemImage || `API ${selectedInstance.apiLevel}`}</strong></span>
              <span>Status: <strong style={{ color: 'var(--text)' }}>{selectedInstance.state}</strong></span>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, fontSize: 12.5 }}>
            <div><strong>Emulator FPS:</strong> {isRunning ? `${frameInfo.emulatorFps} FPS` : '—'}</div>
            <div><strong>Received FPS:</strong> {isRunning ? `${frameInfo.receivedFps} FPS` : '—'}</div>
            <div><strong>Decoded FPS:</strong> {isRunning ? `${frameInfo.decodedFps} FPS` : '—'}</div>
            <div><strong>Rendered FPS:</strong> {isRunning ? `${frameInfo.renderedFps} FPS` : '—'}</div>
            <div><strong>Monitor Refresh:</strong> {monitorHz} Hz</div>
            <div><strong>Dropped Frames:</strong> {isRunning ? frameInfo.droppedFrames : 0}</div>
            <div><strong>Del / Dec / Render:</strong> {frameInfo.hasFrame ? `${frameInfo.deliveryDelayMs}ms / ${frameInfo.decodeDelayMs}ms / ${frameInfo.renderDelayMs}ms` : '—'}</div>
            <div><strong>Input to Render:</strong> {frameInfo.inputLatencyMs ? `${frameInfo.inputLatencyMs} ms` : '—'}</div>
            <div><strong>Transport / HW:</strong> {frameInfo.activeTransport} ({frameInfo.hwAccelMode})</div>
            <div><strong>Renderer:</strong> {frameInfo.rendererBackend}</div>
            <div><strong>Audio Stream:</strong> {audioStatus.status}{audioStatus.status === 'streaming' ? ` (${Math.round(audioStatus.sampleRate / 1000)}kHz · ${audioStatus.latencyMs}ms)` : audioStatus.reason ? ` (${audioStatus.reason})` : ''}</div>
            <div><strong>gRPC Booted:</strong> {bootInfo ? String(bootInfo.grpcBooted) : '—'}</div>
            <div><strong>Launcher Ready:</strong> {bootInfo ? String(bootInfo.launcherReady) : '—'}</div>
            {frameInfo.streamError && (
              <div style={{ gridColumn: '1 / -1', color: '#f59e0b' }}>
                <strong>Stream diagnostic:</strong> {frameInfo.streamError}
              </div>
            )}
          </div>
        </div>
      )}

      {showCreate && (
        <form className="panel-card" onSubmit={handleCreate} style={{ marginBottom: 14, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ margin: 0 }}>Create New UNI Mobile Instance</h4>
            <button type="button" className="secondary-btn" onClick={() => setShowCreate(false)}>Cancel</button>
          </div>
          {availableImages.length === 0 && (
            <div style={{ fontSize: 12, color: '#f59e0b' }}>
              No installed Android SDK system images detected. Install optional emulator and SDK components in Android SDK Center, or create a metadata-only configuration.
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div className="km-field">
              <label>Instance name</label>
              <input
                className="km-input"
                value={createForm.name}
                onChange={e => setCreateForm(f => ({ ...f, name: e.target.value }))}
                required
              />
            </div>
            <div className="km-field">
              <label>RAM (MB)</label>
              <input
                className="km-input"
                type="number"
                min="1024"
                max="16384"
                step="512"
                style={{ width: 96 }}
                value={createForm.ramMb}
                onChange={e => setCreateForm(f => ({ ...f, ramMb: Number(e.target.value) }))}
              />
            </div>
            <div className="km-field">
              <label>CPU Cores (1–6)</label>
              <input
                className="km-input"
                type="number"
                min="1"
                max="6"
                style={{ width: 84 }}
                value={createForm.cpuCores}
                onChange={e => setCreateForm(f => ({ ...f, cpuCores: Number(e.target.value) }))}
              />
            </div>
            <div className="km-field">
              <label>Resolution</label>
              <select
                className="km-input"
                value={`${createForm.width}x${createForm.height}`}
                onChange={e => {
                  const preset = INSTANCE_RESOLUTION_PRESETS.find(p => `${p.width}x${p.height}` === e.target.value);
                  if (preset) setCreateForm(f => ({ ...f, width: preset.width, height: preset.height, dpi: preset.dpi }));
                }}
              >
                {INSTANCE_RESOLUTION_PRESETS.map(p => (
                  <option key={p.label} value={`${p.width}x${p.height}`}>{p.label}</option>
                ))}
              </select>
            </div>
            <div className="km-field">
              <label>DPI</label>
              <input
                className="km-input"
                type="number"
                min="120"
                max="640"
                step="20"
                style={{ width: 76 }}
                value={createForm.dpi}
                onChange={e => setCreateForm(f => ({ ...f, dpi: Number(e.target.value) }))}
              />
            </div>
            <div className="km-field">
              <label>Renderer</label>
              <select
                className="km-input"
                value={createForm.gpuMode}
                onChange={e => setCreateForm(f => ({ ...f, gpuMode: e.target.value }))}
              >
                <option value="auto">Auto</option>
                <option value="angle">ANGLE</option>
                <option value="swiftshader">SwiftShader</option>
              </select>
            </div>
            <div className="km-field" style={{ flex: 1, minWidth: 220 }}>
              <label>Android system image</label>
              <select
                className="km-input"
                value={createForm.systemImage}
                onChange={e => setCreateForm(f => ({ ...f, systemImage: e.target.value }))}
              >
                <option value="">Metadata only (configure later)</option>
                {availableImages.map(img => (
                  <option key={img.packageName} value={img.packageName}>
                    {img.packageName}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="primary-btn" disabled={busyAction === 'create'}>
              {busyAction === 'create' ? 'Creating…' : 'Create Instance'}
            </button>
          </div>
        </form>
      )}

      <div ref={stageRef} className={`mirror-panel ${virtualTab === 'device' ? '' : 'page-hidden'}`}>
        <div className="mirror-toolbar">
          <div className="mirror-status">
            <span className={`pill ${isRunning ? 'good' : 'muted'}`}>
              {isRunning ? (frameInfo.hasFrame ? 'LIVE' : 'BOOTING') : 'STOPPED'}
            </span>
            {activeGame && (
              <span style={{ fontWeight: 600, fontSize: 13 }}>{activeGame.name}</span>
            )}
            {activeProfile && (
              <span className={`pill ${keymapMode === 'play' ? 'good' : 'muted'}`} style={{ fontSize: 11 }}>
                {activeProfile.name}{keymapMode === 'play' ? ' · Active' : ''}
              </span>
            )}
            {gamepadStatus.connected && (
              <span className="pill ok" style={{ fontSize: 11 }} title={gamepadStatus.id}>
                <Gamepad2 size={11} /> Pad Ready
              </span>
            )}
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>
              {isRunning ? `${frameInfo.renderedFps} FPS${frameInfo.hasFrame ? ` · ${frameInfo.activeTransport.toUpperCase()}` : ''}` : '—'}
            </span>
          </div>

          <div className="mirror-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                virtualAudioRef.current?.resume();
                if (!audioEnabled) {
                  setAudioEnabled(true);
                  setAudioMuted(false);
                } else {
                  setAudioMuted(m => !m);
                }
              }}
              title={audioEnabled ? (audioMuted ? 'Unmute virtual audio' : 'Mute virtual audio') : 'Enable virtual audio'}
            >
              {!audioEnabled || audioMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              {!audioEnabled ? 'Audio Off' : audioMuted ? 'Muted' : 'Audio'}
            </button>

            <div className="km-mode-tabs" role="group" aria-label="Virtual keymap mode">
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
                <Edit3 size={13} />
                Edit
              </button>
              <button
                type="button"
                className={`km-mode-btn play ${keymapMode === 'play' ? 'active' : ''}`}
                onClick={() => { setPlacementType(''); setKeymapMode('play'); }}
              >
                <Play size={13} />
                Play
              </button>
            </div>

            <button
              type="button"
              className="secondary-btn"
              onClick={() => setShowControlsDrawer(v => !v)}
            >
              <Gamepad2 size={14} />
              Controls
            </button>

            <button
              type="button"
              className="secondary-btn"
              onClick={() => setShowDiagnostics(v => !v)}
            >
              <SlidersHorizontal size={14} />
              Advanced
            </button>

            <button type="button" className="secondary-btn" onClick={toggleFullscreen}>
              {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              {fullscreen ? 'Exit' : 'Fullscreen'}
            </button>
          </div>
        </div>

        {showDiagnostics && (
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 14px', borderBottom: '1px solid rgba(255,255,255,0.06)', fontSize: 12, color: 'var(--muted)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <span>AVD: <strong style={{ color: 'var(--text)' }}>{selectedInstance?.avdName || '—'}</strong></span>
              <span>Serial: <strong style={{ color: 'var(--text)' }}>{selectedInstance?.adbSerial || '—'}</strong></span>
              <span>{frameInfo.hasFrame ? `${frameInfo.width}×${frameInfo.height}` : '—'}</span>
              <span>{isRunning ? `Emu ${frameInfo.emulatorFps} / Rx ${frameInfo.receivedFps} / Dec ${frameInfo.decodedFps} / Render ${frameInfo.renderedFps} FPS` : '—'}</span>
              <span>{`Monitor ${monitorHz} Hz · Dropped ${isRunning ? frameInfo.droppedFrames : 0}`}</span>
              <span>{frameInfo.hasFrame ? `Del ${frameInfo.deliveryDelayMs}ms · Dec ${frameInfo.decodeDelayMs}ms · Ren ${frameInfo.renderDelayMs}ms${frameInfo.inputLatencyMs ? ` · In ${frameInfo.inputLatencyMs}ms` : ''} (${frameInfo.rendererBackend})` : frameInfo.streamStatus}</span>
              <span>Audio: <strong style={{ color: 'var(--text)' }}>{audioStatus.status}</strong>{audioStatus.status === 'streaming' ? ` (${audioStatus.latencyMs}ms)` : ''}</span>
              {frameInfo.streamError && <span style={{ color: '#f59e0b' }}>{frameInfo.streamError}</span>}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <select
                className="mirror-select"
                value={resolutionMode}
                onChange={e => setResolutionMode(e.target.value)}
                aria-label="Virtual resolution"
                style={{ minWidth: 110 }}
              >
                {Object.entries(VIRTUAL_RESOLUTION_MODES).map(([key, cfg]) => (
                  <option key={key} value={key}>{cfg.label}</option>
                ))}
              </select>

              <select
                className="mirror-select"
                value={qualityMode}
                onChange={e => setQualityMode(e.target.value)}
                aria-label="Virtual stream quality"
                style={{ minWidth: 118 }}
              >
                {Object.entries(VIRTUAL_QUALITY_MODES).map(([key, cfg]) => (
                  <option key={key} value={key}>{cfg.label}</option>
                ))}
              </select>

              <select
                className="mirror-select"
                value={transportMode}
                onChange={e => setTransportMode(e.target.value)}
                aria-label="Virtual transport"
                style={{ minWidth: 96 }}
              >
                <option value="h264">H.264 Stream</option>
                <option value="auto">Auto (H.264 + Fallback)</option>
                <option value="rgba">RGBA8888</option>
              </select>

              <select
                className="mirror-select"
                value={targetFpsMode}
                onChange={e => setTargetFpsMode(e.target.value)}
                aria-label="Virtual target FPS"
                style={{ minWidth: 88 }}
              >
                {VIRTUAL_FPS_MODES.map(m => (
                  <option key={m} value={m}>{m === 'auto' ? 'Auto FPS' : `${m} FPS`}</option>
                ))}
              </select>

              {selectedInstance && selectedInstance.source !== 'android-studio' && (
                <select
                  className="mirror-select"
                  value={selectedInstance.gpuMode || 'auto'}
                  onChange={async e => {
                    try {
                      await virtualApi?.update?.(selectedInstance.id, { gpuMode: e.target.value });
                      await refreshInstances();
                      setNotice(`Updated GPU renderer to "${e.target.value}" (applies on next restart).`);
                    } catch (err) {
                      setError(err?.message || 'Could not update renderer.');
                    }
                  }}
                  aria-label="Instance GPU renderer"
                  style={{ minWidth: 105 }}
                >
                  <option value="auto">GPU: Auto</option>
                  <option value="angle">GPU: ANGLE</option>
                  <option value="swiftshader">GPU: SwiftShader</option>
                </select>
              )}

              <button
                type="button"
                className="secondary-btn"
                onClick={() => setAudioEnabled(v => !v)}
              >
                {audioEnabled ? 'Disable Audio' : 'Enable Audio'}
              </button>

              <button
                type="button"
                className="secondary-btn"
                disabled={!isRunning || busyAction === 'install'}
                onClick={handleInstallApk}
              >
                <PackagePlus size={14} />
                {busyAction === 'install' ? 'Installing…' : 'Install APK'}
              </button>
            </div>
          </div>
        )}

        {showControlsDrawer && (
          <div style={{ marginBottom: 12 }}>
            <GameControlsPanel
              embedded
              profiles={profiles}
              activeProfile={activeProfile}
              mode={keymapMode}
              setMode={setKeymapMode}
              overlayOpacity={overlayOpacity}
              setOverlayOpacity={setOverlayOpacity}
              hudScale={hudScale}
              setHudScale={setHudScale}
              legacyFallback={false}
              setLegacyFallback={() => {}}
              selectedControlId={selectedControlId}
              setSelectedControlId={setSelectedControlId}
              placementType={placementType}
              setPlacementType={setPlacementType}
              aimLocked={aimLocked}
              apps={virtualApps}
              onSelectProfile={handleSelectControlProfile}
              onSaveProfile={onSaveProfile}
              onCreateProfile={() => onSaveProfile?.(createBlankProfile(`Virtual Profile ${profiles.length + 1}`))}
              onDuplicateProfile={() => activeProfile && onSaveProfile?.({
                ...activeProfile,
                id: `profile-${Date.now().toString(36)}`,
                name: `${activeProfile.name} (Copy)`
              })}
              onDeleteProfile={() => activeProfile && onDeleteProfile?.(activeProfile.id)}
              onResetDefaults={onResetDefaults}
              onImportProfile={onImportProfile}
              onExportProfile={onExportProfile}
              onUpdateProfile={onUpdateProfile}
              onAddControl={handleAddControl}
              onUpdateControl={handleUpdateControl}
              onDeleteControl={handleDeleteControl}
              onJumpToMirror={() => setShowControlsDrawer(false)}
              enableAdvancedControls
              gamepadStatus={gamepadStatus}
              onCalibrateGamepad={handleCalibrateGamepad}
              onRefreshGamepad={handleRefreshGamepad}
              activeGame={activeGame}
            />
          </div>
        )}

        <div className="mirror-viewport" style={{ maxHeight: fullscreen ? 'calc(100vh - 96px)' : '70vh', overflow: 'hidden' }}>
          {isRunning ? (
            <div
              ref={wrapRef}
              tabIndex={0}
              className="mirror-screen-wrap"
              style={{
                aspectRatio: buildVirtualViewportAspectRatio(
                  frameInfo.width || selectedInstance?.width,
                  frameInfo.height || selectedInstance?.height
                ),
                maxHeight: fullscreen ? 'calc(100vh - 110px)' : '66vh',
                maxWidth: '100%',
                margin: '0 auto',
                outline: 'none'
              }}
              onPointerDown={handleViewportPointerDown}
              onPointerMove={handleViewportPointerMove}
              onPointerUp={handleViewportPointerUp}
              onPointerCancel={handleViewportPointerUp}
              onMouseDown={e => { if (active && keymapMode === 'play') runtimeRef.current?.handleMouseDown(e); }}
              onMouseUp={e => { if (active && keymapMode === 'play') runtimeRef.current?.handleMouseUp(e); }}
              onMouseMove={e => { if (active && keymapMode === 'play') runtimeRef.current?.handleMouseMove(e); }}
              onKeyDown={handleViewportKeyDown}
              onKeyUp={handleViewportKeyUp}
              onContextMenu={e => e.preventDefault()}
            >
              <canvas
                ref={canvasRef}
                className="mirror-screen"
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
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
                <Cpu size={34} />
              </div>
              <strong>
                {selectedInstance
                  ? `Virtual device "${selectedInstance.name}" is stopped`
                  : 'Create or select a Virtual Android instance'}
              </strong>
              <p>
                {selectedInstance
                  ? 'Select Start above to boot this isolated virtual device via gRPC.'
                  : 'Click Create to configure an isolated virtual Android environment.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
