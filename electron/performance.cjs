const os = require('node:os');
const fs = require('node:fs');
const { execFile } = require('node:child_process');

const EMULATOR_PROFILES = {
  balanced: {
    id: 'balanced',
    label: 'Balanced (Default)',
    description: 'Uses the AVD configured CPU, memory, and GPU settings.',
    args: []
  },
  performance: {
    id: 'performance',
    label: 'High Performance (GPU Host)',
    description: 'Requests host GPU acceleration, 4 CPU cores, and 4096 MB RAM.',
    args: ['-gpu', 'host', '-cores', '4', '-memory', '4096']
  },
  lowMemory: {
    id: 'lowMemory',
    label: 'Low Memory (2 GB)',
    description: 'Limits RAM to 2048 MB and 2 CPU cores for lighter background usage.',
    args: ['-gpu', 'auto', '-cores', '2', '-memory', '2048']
  }
};

function getEmulatorProfileArgs(profileId) {
  return EMULATOR_PROFILES[profileId]?.args || [];
}

function getHostMetrics() {
  const cpus = os.cpus() || [];
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);

  return {
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    cpuCores: cpus.length,
    totalRamMb: Math.round(totalBytes / (1024 * 1024)),
    usedRamMb: Math.round(usedBytes / (1024 * 1024)),
    freeRamMb: Math.round(freeBytes / (1024 * 1024)),
    ramUsedPct: totalBytes ? Math.round((usedBytes / totalBytes) * 100) : 0
  };
}

function parseMeminfo(output) {
  const totalKb = Number(output.match(/MemTotal:\s*(\d+)\s*kB/i)?.[1] || 0);
  const availKb = Number(
    output.match(/MemAvailable:\s*(\d+)\s*kB/i)?.[1]
      || output.match(/MemFree:\s*(\d+)\s*kB/i)?.[1]
      || 0
  );
  if (!totalKb) {
    return { totalRamMb: null, availableRamMb: null, usedRamPct: null };
  }
  const usedKb = Math.max(0, totalKb - availKb);
  return {
    totalRamMb: Math.round(totalKb / 1024),
    availableRamMb: Math.round(availKb / 1024),
    usedRamPct: Math.round((usedKb / totalKb) * 100)
  };
}

function parseLoadAvg(output) {
  const parts = String(output || '').trim().split(/\s+/);
  if (parts.length < 3) return null;
  const one = Number(parts[0]);
  const five = Number(parts[1]);
  const fifteen = Number(parts[2]);
  if (![one, five, fifteen].every(Number.isFinite)) return null;
  return { one, five, fifteen };
}

function parseDisplayRefresh(output) {
  const renderMatch = String(output || '').match(/renderFrameRate\s+([\d.]+)/i);
  const supportedMatch = String(output || '').match(/supportedRefreshRates\s+\[([^\]]+)\]/i);
  const activeHz = renderMatch ? Math.round(Number(renderMatch[1])) : null;
  const supportedHz = supportedMatch
    ? supportedMatch[1]
        .split(',')
        .map(v => Math.round(Number(v.trim())))
        .filter(n => Number.isFinite(n) && n > 0)
    : [];
  return {
    activeHz: Number.isFinite(activeHz) && activeHz > 0 ? activeHz : null,
    supportedHz: [...new Set(supportedHz)].sort((a, b) => a - b)
  };
}

function parseBatteryMetrics(output) {
  const level = output.match(/level:\s*(\d+)/i)?.[1];
  const temp = output.match(/temperature:\s*(\d+)/i)?.[1];
  return {
    batteryLevel: level !== undefined ? Number(level) : null,
    batteryTempC: temp !== undefined ? Number((Number(temp) / 10).toFixed(1)) : null
  };
}

function parseOpenglVersion(rawValue) {
  const num = Number(rawValue);
  if (!Number.isInteger(num) || num <= 0) return 'Unknown';
  const major = (num >> 16) & 0xffff;
  const minor = num & 0xffff;
  return `OpenGL ES ${major}.${minor}`;
}

function defaultCheckWindowsVirtualization() {
  if (process.platform !== 'win32') {
    return Promise.resolve({
      virtualizationSupported: 'unknown',
      firmwareEnabled: 'unknown',
      hypervisorAvailable: 'unknown',
      source: 'non-windows'
    });
  }
  return new Promise(resolve => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        "$cs = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue; $cpu = Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1; [pscustomobject]@{ hypervisor=$cs.HypervisorPresent; virtFirmware=$cpu.VirtualizationFirmwareEnabled; secondLevel=$cpu.SecondLevelAddressTranslationExtensions } | ConvertTo-Json -Compress"
      ],
      { windowsHide: true, timeout: 4000 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve({
            virtualizationSupported: 'unknown',
            firmwareEnabled: 'unknown',
            hypervisorAvailable: 'unknown',
            source: 'unavailable'
          });
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          const firmwareEnabled = typeof parsed.virtFirmware === 'boolean' ? parsed.virtFirmware : 'unknown';
          const hypervisorAvailable = typeof parsed.hypervisor === 'boolean' ? parsed.hypervisor : 'unknown';
          const virtualizationSupported = firmwareEnabled === true || hypervisorAvailable === true || parsed.secondLevel === true
            ? true
            : (firmwareEnabled === false ? false : 'unknown');
          resolve({
            virtualizationSupported,
            firmwareEnabled,
            hypervisorAvailable,
            source: 'win32-cim'
          });
        } catch {
          resolve({
            virtualizationSupported: 'unknown',
            firmwareEnabled: 'unknown',
            hypervisorAvailable: 'unknown',
            source: 'parse-error'
          });
        }
      }
    );
  });
}

async function getEmulatorCompatibility(options = {}) {
  const host = getHostMetrics();
  const targetPath = options.targetPath || os.homedir();
  let freeDiskMb = 0;
  try {
    const stat = fs.statfsSync(targetPath);
    freeDiskMb = Math.round((Number(stat.bavail) * Number(stat.bsize)) / (1024 * 1024));
  } catch {
    freeDiskMb = 0;
  }

  const virtFn = options.checkVirtualizationFn || defaultCheckWindowsVirtualization;
  const virt = await virtFn();
  const minRamOk = host.totalRamMb >= 4096;
  const minDiskOk = freeDiskMb === 0 ? true : freeDiskMb >= 4096;
  const virtOk = virt.virtualizationSupported === true || virt.firmwareEnabled === true || virt.hypervisorAvailable === true;

  const notes = [];
  if (!virtOk) {
    notes.push(
      virt.virtualizationSupported === false
        ? 'Hardware virtualization (VT-x / AMD-V) appears disabled in BIOS/UEFI. Physical phone USB debugging and mirroring still work.'
        : 'Hardware virtualization status could not be confirmed automatically.'
    );
  }
  if (!minRamOk) {
    notes.push(`System RAM (${host.totalRamMb} MB) is below 4096 MB recommended for Android Emulator.`);
  }
  if (freeDiskMb > 0 && freeDiskMb < 4096) {
    notes.push(`Free disk space (${freeDiskMb} MB) is below 4096 MB recommended for AVD images.`);
  }

  return {
    platform: host.platform,
    cpuModel: host.cpuModel,
    cpuCores: host.cpuCores,
    totalRamMb: host.totalRamMb,
    freeRamMb: host.freeRamMb,
    freeDiskMb,
    virtualizationSupported: virt.virtualizationSupported,
    firmwareEnabled: virt.firmwareEnabled,
    hypervisorAvailable: virt.hypervisorAvailable,
    hardwareReady: Boolean(virtOk && minRamOk && minDiskOk),
    emulatorBinaryInstalled: Boolean(options.emulatorAvailable),
    notes
  };
}

module.exports = {
  EMULATOR_PROFILES,
  getEmulatorProfileArgs,
  getHostMetrics,
  getEmulatorCompatibility,
  parseMeminfo,
  parseLoadAvg,
  parseDisplayRefresh,
  parseBatteryMetrics,
  parseOpenglVersion
};
