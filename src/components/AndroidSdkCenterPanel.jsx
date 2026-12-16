import React, { useState } from 'react';
import {
  AlertCircle,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  Layers3,
  RefreshCw,
  Terminal
} from 'lucide-react';

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value <= 0) return '0 B';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function AndroidSdkCenterPanel({
  sdkStatus,
  emulatorCompat,
  devices,
  diagnosticLogs,
  busy,
  error,
  progressLogs,
  onVerify,
  onRepair,
  onRestartAdb,
  onOpenFolder,
  onInstallOptional,
  onRefresh
}) {
  const [acceptLicense, setAcceptLicense] = useState(false);

  const ready = Boolean(sdkStatus?.ready);
  const offlineReady = Boolean(sdkStatus?.offlineReady ?? ready);
  const runtimeDeps = sdkStatus?.runtimeDependencies || null;
  const integrity = sdkStatus?.integrity || null;
  const components = Array.isArray(sdkStatus?.components) ? sdkStatus.components : [];
  const storage = sdkStatus?.storage || {};
  const coreBytes = (storage.platformToolsBytes || 0) + (storage.scrcpyBytes || 0);
  const optionalBytes = storage.optionalBytes || 0;
  const compById = Object.fromEntries(components.map(c => [c.id, c]));
  const deviceList = Array.isArray(devices) ? devices : [];
  const deviceCount = deviceList.length;

  return (
    <section className="section" id="sdk-center">
      <div className="section-heading">
        <div>
          <h2>Android SDK Center</h2>
          <p>Self-contained built-in Android SDK runtime, checksum verification, and optional emulator components</p>
        </div>

        <div className="heading-actions">
          <button
            type="button"
            className="secondary-btn"
            disabled={busy}
            onClick={onVerify}
          >
            <RefreshCw size={14} className={busy ? 'spin' : ''} />
            Verify SDK
          </button>

          <button
            type="button"
            className={ready ? 'secondary-btn' : 'primary-btn'}
            disabled={busy}
            onClick={onRepair}
          >
            <Download size={14} />
            {busy ? 'Working…' : 'Repair SDK'}
          </button>

          <button
            type="button"
            className="secondary-btn"
            disabled={busy}
            onClick={onRestartAdb}
          >
            <RefreshCw size={14} />
            Restart ADB
          </button>

          <button
            type="button"
            className="secondary-btn"
            disabled={busy}
            onClick={onOpenFolder}
          >
            <FolderOpen size={14} />
            Open SDK Folder
          </button>
        </div>
      </div>

      {error && (
        <div className="notice" role="alert" style={{ marginBottom: 14 }}>
          <span>{error}</span>
          <button type="button" onClick={onRefresh}>Refresh status</button>
        </div>
      )}

      <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        <span className={`pill ${ready ? 'good' : 'warn'}`}>
          Built-in Android SDK: {ready ? 'Ready' : 'Attention Needed'}
        </span>
        <span className={`pill ${offlineReady ? 'good' : 'warn'}`}>
          Offline Core: {offlineReady ? 'Ready' : 'Attention Needed'}
        </span>
        <span className={`pill ${runtimeDeps?.valid !== false ? 'good' : 'warn'}`}>
          Runtime DLLs: {runtimeDeps ? `${runtimeDeps.checkedCount - runtimeDeps.missing.length}/${runtimeDeps.checkedCount} Verified` : 'Checking'}
        </span>
        <span className={`pill ${compById['platform-tools']?.healthy ? 'good' : 'warn'}`}>
          ADB: {compById['platform-tools']?.healthy ? 'Ready' : 'Attention Needed'}
        </span>
        <span className={`pill ${sdkStatus?.fastbootAvailable ? 'good' : 'warn'}`}>
          Fastboot: {sdkStatus?.fastbootAvailable ? 'Ready' : 'Missing'}
        </span>
        <span className={`pill ${compById.scrcpy?.healthy ? 'good' : 'warn'}`}>
          scrcpy: {compById.scrcpy?.healthy ? 'Ready' : 'Attention Needed'}
        </span>
        <span className={`pill ${sdkStatus?.emulatorAvailable ? 'good' : 'muted'}`}>
          Emulator: {sdkStatus?.emulatorAvailable ? 'Ready' : 'Optional (Not Installed)'}
        </span>
        <span className={`pill ${deviceCount > 0 ? 'good' : 'muted'}`}>
          Devices: {deviceCount} detected
        </span>
      </div>

      {sdkStatus?.recoveryHint && (
        <section className="setup-banner" style={{ marginBottom: 18 }}>
          <div className="setup-symbol">
            <AlertCircle size={22} />
          </div>
          <div className="setup-copy">
            <strong>{sdkStatus.statusLabel || 'Built-in Android SDK — Attention Needed'}</strong>
            <p>{sdkStatus.recoveryHint}</p>
          </div>
          <button
            type="button"
            className="primary-btn"
            disabled={busy}
            onClick={onRepair}
          >
            Repair SDK now
          </button>
        </section>
      )}

      <div className="stats-grid" style={{ marginBottom: 18 }}>
        <div className="stat-card">
          <div className="stat-icon purple">
            <Layers3 size={18} />
          </div>
          <span>Built-in SDK version</span>
          <strong>{sdkStatus?.sdkVersion || '—'}</strong>
          <small>
            ADB {sdkStatus?.adbVersion || 'Unavailable'} · scrcpy {sdkStatus?.scrcpyVersion || 'Unavailable'}
          </small>
        </div>

        <div className="stat-card">
          <div className="stat-icon green">
            <HardDrive size={18} />
          </div>
          <span>Integrity verification</span>
          <strong className="status-word">
            {integrity?.verified
              ? 'Verified'
              : integrity?.status === 'corrupted'
                ? 'Corrupted'
                : integrity?.status === 'missing'
                  ? 'Missing files'
                  : 'Checking…'}
          </strong>
          <small>
            {integrity
              ? `${integrity.verifiedFiles}/${integrity.checkedFiles} SHA-256 verified files`
              : 'SHA-256 verification'}
          </small>
        </div>

        <div className="stat-card">
          <div className="stat-icon blue">
            <Cpu size={18} />
          </div>
          <span>Optional Emulator SDK</span>
          <strong className="status-word">
            {sdkStatus?.emulatorAvailable ? (sdkStatus.emulatorVersion || 'Installed') : 'Optional'}
          </strong>
          <small>
            Platforms: {sdkStatus?.platforms?.length ? sdkStatus.platforms.join(', ') : 'None'} · Build-Tools:{' '}
            {sdkStatus?.buildTools?.length ? sdkStatus.buildTools.join(', ') : 'None'}
          </small>
        </div>

        <div className="stat-card">
          <div className="stat-icon orange">
            <HardDrive size={18} />
          </div>
          <span>Managed SDK storage</span>
          <strong>{formatBytes(storage.totalBytes)}</strong>
          <small>
            Core: {formatBytes(coreBytes)} · Optional: {formatBytes(optionalBytes)}
          </small>
        </div>
      </div>

      <div className="table-wrap" style={{ marginBottom: 18 }}>
        <table>
          <thead>
            <tr>
              <th>COMPONENT</th>
              <th>TYPE</th>
              <th>VERSION</th>
              <th>SOURCE</th>
              <th>SIZE</th>
              <th>STATUS</th>
              <th>LICENSE</th>
            </tr>
          </thead>
          <tbody>
            {components.length ? (
              components.map(comp => {
                const pillClass = comp.healthy
                  ? 'pill good'
                  : comp.mandatory
                    ? 'pill warn'
                    : 'pill muted';
                const statusLabel = comp.healthy
                  ? 'Healthy'
                  : comp.installed
                    ? 'Modified'
                    : comp.mandatory
                      ? 'Missing'
                      : 'Not installed';
                return (
                  <tr key={comp.id}>
                    <td>
                      <strong>{comp.name}</strong>
                    </td>
                    <td>
                      <span className={`pill ${comp.mandatory ? 'good' : 'muted'}`}>
                        {comp.mandatory ? 'Mandatory' : 'Optional'}
                      </span>
                    </td>
                    <td className="mono">{comp.version || '—'}</td>
                    <td>{comp.source || '—'}</td>
                    <td className="mono">{formatBytes(comp.sizeBytes)}</td>
                    <td>
                      <span className={pillClass}>{statusLabel}</span>
                    </td>
                    <td style={{ color: '#94a3b8', fontSize: 10 }}>{comp.license || '—'}</td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7}>
                  <div className="table-empty">Loading built-in Android SDK inventory…</div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="perf-grid">
        <div className="perf-card">
          <div className="perf-card-header">
            <FolderOpen size={16} />
            <strong>Managed SDK configuration</strong>
          </div>
          <div className="perf-stats">
            <div className="perf-stat">
              <span>Status</span>
              <strong>{sdkStatus?.statusLabel || 'Checking…'}</strong>
            </div>
            <div className="perf-stat">
              <span>Active SDK root</span>
              <span className="mono sdk-path-value">{sdkStatus?.sdkPath || 'Initializing…'}</span>
            </div>
            <div className="perf-stat">
              <span>Managed writable SDK</span>
              <span className="mono sdk-path-value">{sdkStatus?.managedSdkDir || '—'}</span>
            </div>
            <div className="perf-stat">
              <span>Bundled read-only store</span>
              <span className="mono sdk-path-value">{sdkStatus?.bundledSdkDir || '—'}</span>
            </div>
            <div className="perf-stat">
              <span>External SDK fallback</span>
              <span className="mono sdk-path-value">
                {sdkStatus?.supplementalSdkDir || 'None required (self-contained)'}
              </span>
            </div>
            <div className="perf-stat">
              <span>Last integrity scan</span>
              <span className="mono">
                {integrity?.checkedAt ? new Date(integrity.checkedAt).toLocaleString() : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="perf-card">
          <div className="perf-card-header">
            <Download size={16} />
            <strong>Optional Emulator, Platforms &amp; Build-Tools</strong>
          </div>
          <p style={{ fontSize: 11.5, color: '#94a3b8', marginBottom: 12, lineHeight: 1.55 }}>
            Physical phone USB detection, ADB, Fastboot, and real-time scrcpy mirroring work offline out of the box.
            Download optional Google Android Command-Line Tools, Android Emulator, SDK Platform 35, and Build-Tools 35.0.0
            only if you want EmuDesk-managed Virtual Devices without Android Studio. Proprietary Google Play system
            images are excluded and must never be bundled.
          </p>

          <label className="sdk-consent-box">
            <input
              type="checkbox"
              checked={acceptLicense}
              onChange={event => setAcceptLicense(event.target.checked)}
              disabled={busy}
            />
            <span>
              I accept the official Google Android SDK License Agreement to download official open-distribution SDK
              packages (<code>emulator</code>, <code>platforms;android-35</code>, <code>build-tools;35.0.0</code>).
            </span>
          </label>

          <div className="row-actions" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="primary-btn"
              disabled={busy || !acceptLicense}
              onClick={() => onInstallOptional?.({
                acceptLicense,
                packages: ['emulator', 'platforms;android-35', 'build-tools;35.0.0']
              })}
            >
              <Download size={14} />
              {sdkStatus?.emulatorAvailable ? 'Reinstall / Update Optional Emulator SDK' : 'Install Optional Emulator SDK'}
            </button>
          </div>

          {Array.isArray(progressLogs) && progressLogs.length > 0 && (
            <div className="activity-box" style={{ marginTop: 12, maxHeight: 140, overflowY: 'auto' }}>
              {progressLogs.map((entry, idx) => (
                <div className="log-row" key={idx}>
                  <span className="log-time">{entry.time}</span>
                  <span className="log-dot info" />
                  <span>{entry.message}</span>
                </div>
              ))}
            </div>
          )}

          {(!progressLogs || progressLogs.length === 0) && (
            <div className="log-empty" style={{ marginTop: 12 }}>
              <Terminal size={14} />
              No optional SDK downloads queued.
            </div>
          )}
        </div>
      </div>

      <div className="perf-grid" style={{ marginTop: 18 }}>
        <div className="perf-card">
          <div className="perf-card-header">
            <HardDrive size={16} />
            <strong>Physical USB Debugging &amp; Runtime Health</strong>
          </div>
          <div className="perf-stats">
            <div className="perf-stat">
              <span>Offline ADB + scrcpy status</span>
              <strong>{offlineReady ? 'Ready (no internet required)' : 'Repair needed'}</strong>
            </div>
            <div className="perf-stat">
              <span>Runtime libraries (SDL2 / FFmpeg / libusb / WinUSB)</span>
              <strong>
                {runtimeDeps
                  ? (runtimeDeps.valid
                    ? `All ${runtimeDeps.checkedCount} verified`
                    : `Missing: ${runtimeDeps.missing.join(', ')}`)
                  : 'Pending check'}
              </strong>
            </div>
            <div className="perf-stat">
              <span>Connected physical devices ({deviceCount})</span>
              {deviceList.length ? (
                <div style={{ display: 'grid', gap: 4, marginTop: 4 }}>
                  {deviceList.map(d => (
                    <span className="mono" key={d.serial}>
                      {d.serial} · {d.state}
                      {d.state === 'unauthorized' ? ' (Accept RSA prompt on phone)' : ''}
                      {d.state === 'offline' ? ' (Reconnect USB or Restart ADB)' : ''}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="mono">No physical Android device connected via USB</span>
              )}
            </div>
          </div>
        </div>

        <div className="perf-card">
          <div className="perf-card-header">
            <Cpu size={16} />
            <strong>Host Emulator Hardware Compatibility</strong>
          </div>
          <div className="perf-stats">
            <div className="perf-stat">
              <span>CPU Virtualization</span>
              <strong>
                {emulatorCompat
                  ? (emulatorCompat.virtualizationSupported === true
                    ? 'Supported'
                    : emulatorCompat.virtualizationSupported === false
                      ? 'Disabled in BIOS/UEFI'
                      : 'Unknown')
                  : 'Open SDK Center to check'}
              </strong>
            </div>
            <div className="perf-stat">
              <span>Host RAM &amp; Free Disk</span>
              <strong>
                {emulatorCompat
                  ? `${emulatorCompat.totalRamMb.toLocaleString()} MB RAM · ${emulatorCompat.freeDiskMb ? `${emulatorCompat.freeDiskMb.toLocaleString()} MB free` : 'Disk unknown'}`
                  : '—'}
              </strong>
            </div>
            {Array.isArray(emulatorCompat?.notes) && emulatorCompat.notes.length > 0 && (
              <div className="perf-stat">
                <span>Compatibility Notes</span>
                <span style={{ fontSize: 11, color: '#94a3b8' }}>{emulatorCompat.notes[0]}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="perf-card" style={{ marginTop: 18 }}>
        <div className="perf-card-header">
          <Terminal size={16} />
          <strong>SDK &amp; ADB diagnostic logs</strong>
        </div>
        {Array.isArray(diagnosticLogs) && diagnosticLogs.length > 0 ? (
          <div className="activity-box" style={{ maxHeight: 170, overflowY: 'auto' }}>
            {diagnosticLogs.slice(0, 20).map((entry, idx) => (
              <div className="log-row" key={idx}>
                <span className="log-time">{entry.time}</span>
                <span className={`log-dot ${entry.level || 'info'}`} />
                <span>{entry.message}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="log-empty">
            <Terminal size={14} />
            No diagnostic events recorded yet in this session.
          </div>
        )}
      </div>
    </section>
  );
}
