import React from 'react';
import { Cpu, Gauge, HardDrive, RefreshCw, Smartphone, Thermometer } from 'lucide-react';

export default function PerformancePanel({
  selectedSerial,
  telemetry,
  busy,
  error,
  emulatorProfile,
  setEmulatorProfile,
  onRefresh
}) {
  const host = telemetry?.host;
  const device = telemetry?.device;
  const profiles = telemetry?.emulatorProfiles || [
    { id: 'balanced', label: 'Balanced (Default)', description: 'Uses the AVD configured CPU, memory, and GPU settings.' },
    { id: 'performance', label: 'High Performance (GPU Host)', description: 'Requests host GPU acceleration, 4 CPU cores, and 4096 MB RAM.' },
    { id: 'lowMemory', label: 'Low Memory (2 GB)', description: 'Limits RAM to 2048 MB and 2 CPU cores for lighter background usage.' }
  ];

  return (
    <section className="section" id="performance">
      <div className="section-heading">
        <div>
          <h2>Performance &amp; diagnostics</h2>
          <p>Host workstation resources, connected Android telemetry, and emulator launch profiles</p>
        </div>

        <button
          type="button"
          className="secondary-btn"
          disabled={busy}
          onClick={onRefresh}
        >
          <RefreshCw size={15} className={busy ? 'spin' : ''} />
          {busy ? 'Sampling…' : 'Sample telemetry'}
        </button>
      </div>

      {error && (
        <div className="notice" role="alert" style={{ marginBottom: 14 }}>
          <span>{error}</span>
        </div>
      )}

      <div className="perf-grid">
        {/* Host workstation metrics */}
        <div className="perf-card">
          <div className="perf-card-header">
            <Cpu size={16} />
            <strong>Host workstation</strong>
          </div>
          {host ? (
            <div className="perf-stats">
              <div className="perf-stat">
                <span>CPU</span>
                <strong>{host.cpuModel} ({host.cpuCores} threads)</strong>
              </div>
              <div className="perf-stat">
                <span>System memory</span>
                <strong>
                  {host.usedRamMb.toLocaleString()} / {host.totalRamMb.toLocaleString()} MB ({host.ramUsedPct}%)
                </strong>
                <div className="perf-bar">
                  <div className="perf-bar-fill" style={{ width: `${host.ramUsedPct}%` }} />
                </div>
              </div>
              <div className="perf-stat">
                <span>Platform</span>
                <strong>{host.platform}</strong>
              </div>
            </div>
          ) : (
            <div className="km-empty">Click Sample telemetry to inspect host resources.</div>
          )}
        </div>

        {/* Connected Android device metrics */}
        <div className="perf-card">
          <div className="perf-card-header">
            <Smartphone size={16} />
            <strong>Connected device ({selectedSerial || 'None'})</strong>
          </div>
          {device ? (
            <div className="perf-stats">
              <div className="perf-stat">
                <span>Device RAM</span>
                <strong>
                  {device.totalRamMb
                    ? `${(device.totalRamMb - device.availableRamMb).toLocaleString()} / ${device.totalRamMb.toLocaleString()} MB (${device.usedRamPct}%)`
                    : 'Not reported'}
                </strong>
                {device.usedRamPct !== null && (
                  <div className="perf-bar">
                    <div className="perf-bar-fill green" style={{ width: `${device.usedRamPct}%` }} />
                  </div>
                )}
              </div>
              <div className="perf-row-mini">
                <div>
                  <span>CPU / ABI</span>
                  <strong>{device.cpuCores ? `${device.cpuCores} cores` : '?'} · {device.abi}</strong>
                </div>
                <div>
                  <span>Display refresh</span>
                  <strong>
                    {device.activeHz ? `${device.activeHz} Hz` : 'Unknown'}
                    {device.supportedHz?.length ? ` (${device.supportedHz.join('/')})` : ''}
                  </strong>
                </div>
              </div>
              <div className="perf-row-mini">
                <div>
                  <span>Graphics</span>
                  <strong>{device.openglVersion}</strong>
                </div>
                <div>
                  <span>Thermal / Battery</span>
                  <strong>
                    <Thermometer size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    {device.batteryTempC !== null ? `${device.batteryTempC} °C` : 'N/A'}
                    {device.batteryLevel !== null ? ` · ${device.batteryLevel}%` : ''}
                  </strong>
                </div>
              </div>
              {device.loadAvg && (
                <div className="perf-stat">
                  <span>Load average (1m / 5m / 15m)</span>
                  <strong>{device.loadAvg.one} / {device.loadAvg.five} / {device.loadAvg.fifteen}</strong>
                </div>
              )}
            </div>
          ) : (
            <div className="km-empty">
              {selectedSerial
                ? 'Click Sample telemetry to read CPU, RAM, refresh rate, and temperature from the selected device.'
                : 'Select a connected ADB device to inspect live device telemetry.'}
            </div>
          )}
        </div>

        {/* Emulator Launch Profiles */}
        <div className="perf-card">
          <div className="perf-card-header">
            <Gauge size={16} />
            <strong>Emulator launch profile</strong>
          </div>
          <div className="perf-profile-list">
            {profiles.map(p => (
              <label
                key={p.id}
                className={`perf-profile-opt ${emulatorProfile === p.id ? 'active' : ''}`}
              >
                <input
                  type="radio"
                  name="emulator-profile"
                  value={p.id}
                  checked={emulatorProfile === p.id}
                  onChange={() => setEmulatorProfile(p.id)}
                />
                <div>
                  <strong>{p.label}</strong>
                  <span>{p.description}</span>
                </div>
              </label>
            ))}
          </div>
          <div className="perf-note">
            <HardDrive size={13} />
            Applied automatically when launching an AVD from Virtual devices.
          </div>
        </div>
      </div>
    </section>
  );
}
