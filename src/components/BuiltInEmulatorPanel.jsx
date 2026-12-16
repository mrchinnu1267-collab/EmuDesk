import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Cpu,
  Download,
  HardDrive,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Square,
  Terminal
} from 'lucide-react';

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '0 B';
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function BuiltInEmulatorPanel({
  active,
  sdkStatus,
  emulatorCompat,
  systemImages,
  telemetry,
  onInstallOptionalSdk,
  onOpenPlayerWorkspace,
  onOpenSdkCenter
}) {
  const [instances, setInstances] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [displayInfo, setDisplayInfo] = useState(null);
  const [fpsConfig, setFpsConfig] = useState(null);
  const [gpuState, setGpuState] = useState(null);
  const [gpuTelemetry, setGpuTelemetry] = useState(null);
  const [liveMetrics, setLiveMetrics] = useState({ fps: 0, frameTimeMs: 0, droppedFrames: 0 });
  const [snapshots, setSnapshots] = useState([]);
  const [snapshotName, setSnapshotName] = useState('');
  const [logs, setLogs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [wizardConsent, setWizardConsent] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: 'EmuDesk Gaming VM',
    systemImage: '',
    cpuCores: 4,
    ramMb: 4096,
    width: 1080,
    height: 1920,
    dpi: 420,
    gpuMode: 'auto',
    performanceProfile: 'balanced'
  });

  const virtualApi = window.androidDesk?.virtual;

  const refreshAll = useCallback(async () => {
    if (!virtualApi) return;
    try {
      const [listRes, dispRes, gState, gTelem] = await Promise.all([
        virtualApi.list?.(),
        virtualApi.getDisplayInfo?.(),
        virtualApi.getGpuState?.().catch(() => null),
        virtualApi.getGpuTelemetry?.().catch(() => null)
      ]);
      const list = listRes?.instances || [];
      setInstances(list);
      if (gState) setGpuState(gState);
      if (gTelem) setGpuTelemetry(gTelem);
      if (dispRes) {
        setDisplayInfo(dispRes);
        const fpsRes = await virtualApi.resolveFpsTarget?.(
          dispRes.emulatorFpsMode ?? 60,
          'balanced'
        ).catch(() => null);
        if (fpsRes) setFpsConfig(fpsRes);
      }
      if (!selectedId && list.length) {
        const managed = list.find(i => i.source === 'managed') || list[0];
        setSelectedId(managed.id);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load built-in emulator state.');
    }
  }, [selectedId, virtualApi]);

  const refreshSelectedDetails = useCallback(async id => {
    if (!id || !virtualApi) return;
    try {
      const [logRes, snapRes] = await Promise.all([
        virtualApi.getLogs?.(id).catch(() => null),
        virtualApi.listSnapshots?.(id).catch(() => null)
      ]);
      if (logRes?.lines) setLogs(logRes.lines);
      if (snapRes?.snapshots) setSnapshots(snapRes.snapshots);
    } catch { /* ignore */ }
  }, [virtualApi]);

  useEffect(() => {
    if (!active) return;
    refreshAll();
  }, [active, refreshAll]);

  useEffect(() => {
    if (!active || !selectedId) return;
    refreshSelectedDetails(selectedId);
  }, [active, selectedId, refreshSelectedDetails]);

  useEffect(() => {
    if (!virtualApi?.onDisplayChanged) return undefined;
    return virtualApi.onDisplayChanged(info => {
      if (info) setDisplayInfo(info);
    });
  }, [virtualApi]);

  useEffect(() => {
    if (!virtualApi?.onFramePacket) return undefined;
    return virtualApi.onFramePacket(pkt => {
      if (pkt && pkt.instanceId === selectedId) {
        setLiveMetrics({
          fps: Number(pkt.fps) || 0,
          frameTimeMs: Number(pkt.frameTimeMs) || 0,
          droppedFrames: Number(pkt.droppedFrames) || 0
        });
      }
    });
  }, [selectedId, virtualApi]);

  const selected = instances.find(i => i.id === selectedId) || instances[0] || null;
  const activeDisplay = displayInfo?.activeDisplay || { label: 'Primary Display', width: 1920, height: 1080, scaleFactor: 1, refreshHz: 60, availableModes: [60] };
  const emulatorInstalled = Boolean(sdkStatus?.emulatorAvailable);
  const hostMetrics = telemetry?.host;

  async function handleCreate(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await virtualApi.create({
        ...createForm,
        systemImage: createForm.systemImage || systemImages?.[0]?.packageName || ''
      });
      if (res?.instance?.id) setSelectedId(res.instance.id);
      setShowCreate(false);
      await refreshAll();
    } catch (err) {
      setError(err?.message || 'Failed to create virtual device.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLifecycle(action) {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'start') await virtualApi.start(selected.id, { performanceProfile: selected.performanceProfile });
      if (action === 'stop') await virtualApi.stop(selected.id, {});
      if (action === 'restart') await virtualApi.restart(selected.id, { performanceProfile: selected.performanceProfile });
      await refreshAll();
      await refreshSelectedDetails(selected.id);
    } catch (err) {
      setError(err?.message || `Failed to ${action} emulator.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDisplayChange(patch) {
    setError('');
    try {
      const updated = await virtualApi.setDisplayPreferences(patch);
      if (updated) {
        setDisplayInfo(updated);
        const fpsRes = await virtualApi.resolveFpsTarget?.(
          updated.emulatorFpsMode ?? 60,
          selected?.performanceProfile || 'balanced'
        ).catch(() => null);
        if (fpsRes) setFpsConfig(fpsRes);
      }
    } catch (err) {
      setError(err?.message || 'Display setting rejected.');
    }
  }

  async function handleGpuChange(patch) {
    setBusy(true);
    setError('');
    try {
      const updated = await virtualApi.setGpuPreferences(patch);
      if (updated) setGpuState(updated);
      if (selected && selected.state === 'running') {
        await virtualApi.restart(selected.id, {
          gpuSelection: updated?.gpuSelection,
          gpuMode: updated?.backendMode,
          performanceProfile: selected.performanceProfile
        });
      }
      await refreshAll();
    } catch (err) {
      setError(err?.message || 'Unable to update GPU settings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSnapshot() {
    if (!selected || !snapshotName.trim()) return;
    setBusy(true);
    setError('');
    try {
      await virtualApi.saveSnapshot(selected.id, snapshotName.trim());
      setSnapshotName('');
      await refreshSelectedDetails(selected.id);
    } catch (err) {
      setError(err?.message || 'Unable to save snapshot.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadSnapshot(name) {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      await virtualApi.loadSnapshot(selected.id, name);
      await refreshSelectedDetails(selected.id);
    } catch (err) {
      setError(err?.message || 'Unable to load snapshot.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section" id="builtin-emulator">
      <div className="section-heading">
        <div>
          <h2>Built-in Emulator &amp; High-Refresh Display Engine</h2>
          <p>Self-contained Android Emulator workspace, refresh-rate pacing (60&ndash;164 Hz), snapshots, and live telemetry</p>
        </div>

        <div className="heading-actions">
          <button type="button" className="secondary-btn" disabled={busy} onClick={refreshAll}>
            <RefreshCw size={14} className={busy ? 'spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={busy}
            onClick={() => setShowCreate(prev => !prev)}
          >
            <Plus size={14} />
            {showCreate ? 'Cancel' : 'Create Device'}
          </button>
        </div>
      </div>

      {error && (
        <div className="notice" role="alert" style={{ marginBottom: 14 }}>
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>Dismiss</button>
        </div>
      )}

      {/* First-Time Emulator Setup Wizard */}
      {!emulatorInstalled && (
        <section className="setup-banner" style={{ marginBottom: 18 }}>
          <div className="setup-symbol">
            <AlertCircle size={22} />
          </div>
          <div className="setup-copy">
            <strong>Built-in Emulator First-Time Setup Wizard</strong>
            <p>
              Physical Android USB debugging &amp; scrcpy work offline already. Google&apos;s Android Emulator, Platforms,
              and Build-Tools are governed by the official Google Android SDK License Agreement and are downloaded into
              EmuDesk&apos;s private SDK folder only with your explicit consent (never silently).
            </p>
            <label className="sdk-consent-box" style={{ marginTop: 8 }}>
              <input
                type="checkbox"
                checked={wizardConsent}
                onChange={e => setWizardConsent(e.target.checked)}
              />
              <span>I accept the official Google Android SDK License Agreement to install Emulator, Platform 35, Build-Tools, and Android 35 System Image.</span>
            </label>
          </div>
          <div className="row-actions" style={{ flexDirection: 'column', gap: 6 }}>
            <button
              type="button"
              className="primary-btn"
              disabled={busy || !wizardConsent}
              onClick={() => onInstallOptionalSdk?.({
                acceptLicense: wizardConsent,
                packages: ['emulator', 'platforms;android-35', 'build-tools;35.0.0', 'system-images;android-35;google_apis;x86_64']
              })}
            >
              <Download size={14} />
              Install Emulator Runtime
            </button>
            <button type="button" className="secondary-btn" onClick={onOpenSdkCenter}>
              Open SDK Center
            </button>
          </div>
        </section>
      )}

      {/* Real-Time Performance Dashboard */}
      <div className="stats-grid" style={{ marginBottom: 18 }}>
        <div className="stat-card">
          <div className="stat-icon green">
            <Activity size={18} />
          </div>
          <span>Actual Emulator FPS</span>
          <strong>{selected?.state === 'running' ? `${liveMetrics.fps} FPS` : 'Idle'}</strong>
          <small>
            Target: {fpsConfig?.effectiveCapFps || 60} FPS · Frame time: {liveMetrics.frameTimeMs ? `${liveMetrics.frameTimeMs} ms` : '—'} · Dropped: {liveMetrics.droppedFrames}
          </small>
        </div>

        <div className="stat-card">
          <div className="stat-icon blue">
            <Monitor size={18} />
          </div>
          <span>Active Monitor Refresh</span>
          <strong>{activeDisplay.refreshHz} Hz</strong>
          <small>
            {activeDisplay.width}&times;{activeDisplay.height} ({Math.round((activeDisplay.scaleFactor || 1) * 100)}% DPI) · Effective: {displayInfo?.refreshConfig?.effectiveHz || activeDisplay.refreshHz} Hz
          </small>
        </div>

        <div className="stat-card">
          <div className="stat-icon purple">
            <Cpu size={18} />
          </div>
          <span>Host CPU, RAM &amp; Virt</span>
          <strong>
            {emulatorCompat?.virtualizationSupported === true
              ? 'VT-x / AMD-V Ready'
              : emulatorCompat?.virtualizationSupported === false
                ? 'Virt Disabled'
                : 'Checking…'}
          </strong>
          <small>
            {hostMetrics ? `${hostMetrics.cpuCores} threads · ${hostMetrics.usedRamMb}/${hostMetrics.totalRamMb} MB RAM` : 'Open Performance to sample'}
          </small>
        </div>

        <div className="stat-card">
          <div className="stat-icon orange">
            <HardDrive size={18} />
          </div>
          <span>GPU Engine &amp; VRAM</span>
          <strong className="status-word" style={{ fontSize: 13 }}>
            {selected?.resolvedGpu?.selectedGpuName || gpuState?.resolved?.selectedGpuName || 'Automatic'}
          </strong>
          <small>
            Backend: {selected?.resolvedGpu?.backendId || gpuState?.resolved?.backendId || 'auto'}
            {gpuTelemetry?.nvidia ? ` · ${gpuTelemetry.nvidia.utilizationPct}% util · ${gpuTelemetry.nvidia.vramUsedMb}/${gpuTelemetry.nvidia.vramTotalMb} MB VRAM` : ''}
            {` · SDK: ${formatBytes(sdkStatus?.storage?.totalBytes)}`}
          </small>
        </div>
      </div>

      {/* Create Device Form */}
      {showCreate && (
        <form className="avd-creator" style={{ marginBottom: 18, flexWrap: 'wrap', gap: 10 }} onSubmit={handleCreate}>
          <input
            className="km-input"
            placeholder="Virtual device name"
            value={createForm.name}
            onChange={e => setCreateForm(f => ({ ...f, name: e.target.value }))}
            required
          />
          <select
            className="mirror-select"
            value={createForm.systemImage || systemImages?.[0]?.packageName || ''}
            onChange={e => setCreateForm(f => ({ ...f, systemImage: e.target.value }))}
          >
            {systemImages?.length ? (
              systemImages.map(img => (
                <option key={img.packageName} value={img.packageName}>
                  {img.api} · {img.tag} ({img.abi})
                </option>
              ))
            ) : (
              <option value="">Metadata-only config (no system image)</option>
            )}
          </select>
          <select
            className="mirror-select"
            value={createForm.gpuMode}
            onChange={e => setCreateForm(f => ({ ...f, gpuMode: e.target.value }))}
          >
            <option value="auto">GPU: Auto</option>
            <option value="host">GPU: Host Hardware</option>
            <option value="angle">GPU: ANGLE</option>
            <option value="swiftshader">GPU: SwiftShader (Fallback)</option>
          </select>
          <select
            className="mirror-select"
            value={createForm.performanceProfile}
            onChange={e => setCreateForm(f => ({ ...f, performanceProfile: e.target.value }))}
          >
            <option value="balanced">Profile: Balanced</option>
            <option value="performance">Profile: High Performance</option>
            <option value="adaptive">Profile: Adaptive</option>
          </select>
          <select
            className="mirror-select"
            value={createForm.cpuCores}
            onChange={e => setCreateForm(f => ({ ...f, cpuCores: Number(e.target.value) }))}
          >
            {[2, 4, 6].map(c => <option key={c} value={c}>{c} CPU cores</option>)}
          </select>
          <select
            className="mirror-select"
            value={createForm.ramMb}
            onChange={e => setCreateForm(f => ({ ...f, ramMb: Number(e.target.value) }))}
          >
            {[2048, 4096, 6144, 8192].map(r => <option key={r} value={r}>{r} MB RAM</option>)}
          </select>
          <button type="submit" className="primary-btn" disabled={busy}>Create</button>
        </form>
      )}

      {/* Main Split Grid: Virtual Devices & Controls vs Display & Refresh Rate Engine */}
      <div className="perf-grid" style={{ marginBottom: 18 }}>
        <div className="perf-card">
          <div className="perf-card-header">
            <Monitor size={16} />
            <strong>My Virtual Devices ({instances.length})</strong>
          </div>

          {instances.length ? (
            <div style={{ display: 'grid', gap: 10 }}>
              <select
                className="mirror-select"
                value={selected?.id || ''}
                onChange={e => setSelectedId(e.target.value)}
              >
                {instances.map(inst => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name} ({inst.state.toUpperCase()} · Android API {inst.apiLevel}{inst.source === 'android-studio' ? ' · Read-Only Studio AVD' : ''})
                  </option>
                ))}
              </select>

              {selected && (
                <>
                  <div className="perf-stats">
                    <div className="perf-stat">
                      <span>Configuration</span>
                      <strong>{selected.width}&times;{selected.height} @ {selected.dpi} DPI · {selected.cpuCores} cores · {selected.ramMb} MB RAM</strong>
                    </div>
                    <div className="perf-stat">
                      <span>Graphics &amp; Performance Profile</span>
                      <strong>{selected.gpuMode} · {selected.performanceProfile || 'balanced'}</strong>
                    </div>
                  </div>

                  <div className="row-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={busy || selected.state === 'running' || !emulatorInstalled}
                      onClick={() => handleLifecycle('start')}
                    >
                      <Play size={14} /> Start Emulator
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={busy || selected.state !== 'running'}
                      onClick={() => handleLifecycle('stop')}
                    >
                      <Square size={14} /> Stop
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={busy || selected.state !== 'running'}
                      onClick={() => handleLifecycle('restart')}
                    >
                      <RefreshCw size={14} /> Restart
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={onOpenPlayerWorkspace}
                    >
                      Open Player Workspace
                    </button>
                  </div>

                  {/* Snapshots */}
                  <div style={{ borderTop: '1px solid #1b2230', paddingTop: 10, marginTop: 4 }}>
                    <strong style={{ fontSize: 11.5, color: '#cbd5e1' }}>Snapshots ({snapshots.length})</strong>
                    <div className="row-actions" style={{ marginTop: 6, flexWrap: 'wrap', gap: 6 }}>
                      <input
                        className="km-input"
                        style={{ width: 170 }}
                        placeholder="Snapshot name"
                        value={snapshotName}
                        onChange={e => setSnapshotName(e.target.value)}
                      />
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={busy || selected.state !== 'running' || !snapshotName.trim()}
                        onClick={handleSaveSnapshot}
                      >
                        Save Snapshot
                      </button>
                    </div>
                    {snapshots.length > 0 && (
                      <div className="row-actions" style={{ marginTop: 6, flexWrap: 'wrap', gap: 6 }}>
                        {snapshots.map(s => (
                          <button
                            key={s}
                            type="button"
                            className="secondary-btn"
                            disabled={busy || selected.state !== 'running'}
                            onClick={() => handleLoadSnapshot(s)}
                          >
                            Load: {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <p style={{ fontSize: 12, color: '#94a3b8' }}>
              No virtual devices configured yet. Click <strong>Create Device</strong> above to add one inside EmuDesk&apos;s isolated AVD storage.
            </p>
          )}
        </div>

        {/* Display, Refresh Rate & FPS Settings */}
        <div className="perf-card">
          <div className="perf-card-header">
            <Activity size={16} />
            <strong>Refresh Rate &amp; Multi-Monitor Display Settings</strong>
          </div>
          <div className="perf-stats">
            <div className="perf-stat">
              <span>Connected Monitors ({displayInfo?.displays?.length || 1})</span>
              <select
                className="mirror-select"
                value={displayInfo?.preferredDisplayId ?? ''}
                onChange={e => handleDisplayChange({ preferredDisplayId: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">Auto (Follow active window)</option>
                {(displayInfo?.displays || []).map(d => (
                  <option key={d.id} value={d.id}>
                    {d.label} · {d.width}&times;{d.height} @ {d.refreshHz} Hz ({Math.round((d.scaleFactor || 1) * 100)}% DPI)
                  </option>
                ))}
              </select>
            </div>

            <div className="perf-stat">
              <span>Display Refresh Rate Target (Preferred 144 Hz · Max 164 Hz)</span>
              <select
                className="mirror-select"
                value={displayInfo?.refreshMode ?? 'auto'}
                onChange={e => handleDisplayChange({
                  refreshMode: e.target.value === 'auto' ? 'auto' : Number(e.target.value)
                })}
              >
                <option value="auto">Automatic (Highest supported up to 164 Hz)</option>
                {[60, 75, 90, 120, 144, 164, 165].map(hz => (
                  <option key={hz} value={hz} disabled={hz > activeDisplay.refreshHz}>
                    {hz} Hz {hz > activeDisplay.refreshHz ? `(Unsupported on ${activeDisplay.refreshHz} Hz display)` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="perf-stat">
              <span>Emulator FPS Target (60&ndash;120 FPS)</span>
              <select
                className="mirror-select"
                value={displayInfo?.emulatorFpsMode ?? 60}
                onChange={e => handleDisplayChange({
                  emulatorFpsMode: e.target.value === 'auto' ? 'auto' : Number(e.target.value)
                })}
              >
                <option value="auto">Automatic (Hardware &amp; display aware)</option>
                <option value={60}>60 FPS (Stable Baseline)</option>
                <option value={90}>90 FPS</option>
                <option value={120}>120 FPS (Maximum Target)</option>
              </select>
            </div>

            <span style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.5 }}>
              {fpsConfig?.note || 'Note: If an Android game locks its render loop to 60 FPS, the emulator delivers up to 60 unique frames per second cleanly without artificial duplication.'}
            </span>

            <div style={{ borderTop: '1px solid #1b2230', paddingTop: 10, marginTop: 4, display: 'grid', gap: 8 }}>
              <div className="perf-stat">
                <span>GPU Selection (Detected Hardware Only)</span>
                <select
                  className="mirror-select"
                  disabled={busy}
                  value={gpuState?.gpuSelection || 'auto'}
                  onChange={e => handleGpuChange({ gpuSelection: e.target.value })}
                >
                  {(gpuState?.choices || [{ id: 'auto', label: 'Automatic (Recommended)' }]).map(c => (
                    <option key={c.id} value={c.id}>
                      {c.label}{c.vramMb ? ` (${c.vramMb} MB VRAM)` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="perf-stat">
                <span>Emulator Graphics Backend</span>
                <select
                  className="mirror-select"
                  disabled={busy}
                  value={gpuState?.backendMode || 'auto'}
                  onChange={e => handleGpuChange({ backendMode: e.target.value })}
                >
                  {(gpuState?.backends || [
                    { id: 'auto', label: 'Auto (Emulator Managed)' },
                    { id: 'host', label: 'Host GPU (OpenGL / Vulkan)' },
                    { id: 'angle', label: 'ANGLE (Direct3D 11)' },
                    { id: 'swiftshader', label: 'SwiftShader (Software Fallback)' }
                  ]).map(b => (
                    <option key={b.id} value={b.id}>{b.label}</option>
                  ))}
                </select>
              </div>
              <span style={{ fontSize: 10.5, color: '#64748b' }}>
                {gpuState?.resolved?.reason || 'Automatic mode benchmarks supported GPUs and falls back safely if hardware acceleration fails.'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Emulator Logs & Troubleshooting */}
      <div className="perf-card">
        <div className="perf-card-header">
          <Terminal size={16} />
          <strong>Emulator Logs &amp; Troubleshooting</strong>
        </div>
        {logs.length > 0 ? (
          <div className="activity-box" style={{ maxHeight: 160, overflowY: 'auto' }}>
            {logs.slice(-30).map((line, i) => (
              <div className="log-row" key={i}>
                <span className="log-dot info" />
                <span className="mono">{line}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="log-empty">
            <Terminal size={14} />
            Start or select a virtual device to view live emulator console logs.
          </div>
        )}
      </div>
    </section>
  );
}
