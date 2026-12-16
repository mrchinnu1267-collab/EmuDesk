const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

function execFileAsync(file, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: 5000, ...options }, (err, stdout, stderr) => {
      if (err) reject(err);
      else resolve({ stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
    });
  });
}

function classifyVendor(name = '', compat = '') {
  const s = `${name} ${compat}`.toLowerCase();
  if (s.includes('nvidia')) return 'nvidia';
  if (s.includes('amd') || s.includes('radeon') || s.includes('advanced micro devices')) return 'amd';
  if (s.includes('intel')) return 'intel';
  if (s.includes('microsoft basic') || s.includes('swiftshader')) return 'software';
  return 'other';
}

function classifyGpuType(vendor, name = '', vramMb = 0) {
  const lower = name.toLowerCase();
  if (vendor === 'software') return 'software';
  if (vendor === 'nvidia') return 'dedicated';
  if (vendor === 'amd') {
    if (lower.includes('rx ') || vramMb >= 2048) return 'dedicated';
    return 'integrated';
  }
  if (vendor === 'intel') {
    if (lower.includes('arc ')) return 'dedicated';
    return 'integrated';
  }
  return vramMb >= 2048 ? 'dedicated' : 'integrated';
}

function makeGpuId(vendor, index, name) {
  const slug = String(name || vendor)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return `${vendor}-${index}-${slug}`;
}

function parseWin32GpusJson(rawJson) {
  let list;
  try {
    const parsed = JSON.parse(rawJson);
    list = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
  } catch {
    return [];
  }

  return list
    .filter(item => item && item.Name)
    .map((item, idx) => {
      const name = String(item.Name).trim();
      const compat = String(item.AdapterCompatibility || '').trim();
      const vendor = classifyVendor(name, compat);
      const rawRam = Number(item.AdapterRAM) || 0;
      const vramMb = rawRam > 0 ? Math.round(rawRam / (1024 * 1024)) : 0;
      const type = classifyGpuType(vendor, name, vramMb);
      return {
        id: makeGpuId(vendor, idx, name),
        name,
        vendor,
        type,
        vramMb,
        driverVersion: String(item.DriverVersion || 'Unknown').trim(),
        status: String(item.Status || 'OK').trim(),
        hardwareAccelerated: vendor !== 'software' && String(item.Status || 'OK').toUpperCase() === 'OK'
      };
    });
}

function getAvailableGpuChoices(gpus = []) {
  const choices = [
    {
      id: 'auto',
      label: 'Automatic (Recommended)',
      vendor: 'auto',
      type: 'auto',
      vramMb: 0,
      available: true
    }
  ];

  for (const gpu of gpus) {
    if (!gpu.hardwareAccelerated) continue;
    choices.push({
      id: gpu.id,
      label: gpu.name,
      vendor: gpu.vendor,
      type: gpu.type,
      vramMb: gpu.vramMb,
      driverVersion: gpu.driverVersion,
      available: true
    });
  }

  choices.push({
    id: 'software',
    label: 'Software Rendering (Fallback)',
    vendor: 'software',
    type: 'software',
    vramMb: 0,
    available: true
  });

  return choices;
}

function getSupportedBackends() {
  return [
    { id: 'auto', emulatorFlag: 'auto', label: 'Auto (Emulator Managed)', hardware: true },
    { id: 'host', emulatorFlag: 'host', label: 'Host GPU (OpenGL / Vulkan)', hardware: true },
    { id: 'angle', emulatorFlag: 'angle_indirect', label: 'ANGLE (Direct3D 11)', hardware: true },
    { id: 'swiftshader', emulatorFlag: 'swiftshader_indirect', label: 'SwiftShader (Software Fallback)', hardware: false }
  ];
}

function resolveEmulatorGpuLaunch({
  gpuSelection = 'auto',
  gpuMode = 'auto',
  gpus = [],
  benchmarkWinner = null
} = {}) {
  const hwGpus = (Array.isArray(gpus) ? gpus : []).filter(g => g.hardwareAccelerated);
  const envPatch = {};

  if (gpuSelection === 'software' || gpuMode === 'swiftshader') {
    return {
      selectedGpuId: 'software',
      selectedGpuName: 'Software Rendering (SwiftShader)',
      vendor: 'software',
      backendId: 'swiftshader',
      emulatorGpuFlag: 'swiftshader_indirect',
      hardwareAccelerated: false,
      envPatch,
      reason: 'Software rendering fallback selected.'
    };
  }

  let targetGpu = null;
  if (gpuSelection && gpuSelection !== 'auto') {
    targetGpu = hwGpus.find(g => g.id === gpuSelection) || null;
  }

  if (!targetGpu && gpuSelection === 'auto') {
    if (benchmarkWinner?.gpuId) {
      targetGpu = hwGpus.find(g => g.id === benchmarkWinner.gpuId) || null;
    }
    if (!targetGpu) {
      targetGpu = hwGpus.find(g => g.type === 'dedicated') || hwGpus[0] || null;
    }
  }

  if (!targetGpu) {
    return {
      selectedGpuId: 'software',
      selectedGpuName: 'Software Rendering (SwiftShader Fallback)',
      vendor: 'software',
      backendId: 'swiftshader',
      emulatorGpuFlag: 'swiftshader_indirect',
      hardwareAccelerated: false,
      envPatch,
      reason: 'No hardware-accelerated GPU detected; using SwiftShader fallback.'
    };
  }

  // Per-process GPU preference hints (never touches Windows registry/global settings)
  if (targetGpu.vendor === 'nvidia') {
    envPatch.SHIM_MCCOMMERCE = '0x00000001';
    envPatch.__NV_PRIME_RENDER_OFFLOAD = '1';
  } else if (targetGpu.vendor === 'amd') {
    envPatch.SHIM_MCCOMMERCE = '0x00000000';
  }

  const effectiveBackend = gpuMode && gpuMode !== 'auto'
    ? gpuMode
    : (benchmarkWinner?.backendId || 'host');
  const flagMap = {
    auto: 'auto',
    host: 'host',
    angle: 'angle_indirect',
    swiftshader: 'swiftshader_indirect'
  };

  return {
    selectedGpuId: targetGpu.id,
    selectedGpuName: targetGpu.name,
    vendor: targetGpu.vendor,
    backendId: effectiveBackend,
    emulatorGpuFlag: flagMap[effectiveBackend] || 'host',
    hardwareAccelerated: effectiveBackend !== 'swiftshader',
    envPatch,
    reason: gpuSelection === 'auto'
      ? `Automatic mode selected ${targetGpu.name} (${effectiveBackend}).`
      : `Manual mode selected ${targetGpu.name} (${effectiveBackend}).`
  };
}

class GpuSelectionEngine {
  constructor(options = {}) {
    this.prefsFile = options.prefsFile || null;
    this.execFn = options.execFn || execFileAsync;
    this.platform = options.platform || process.platform;
    this.cachedGpus = null;
    this.prefs = this._loadPrefs();
  }

  _loadPrefs() {
    if (!this.prefsFile || !fs.existsSync(this.prefsFile)) {
      return { gpuSelection: 'auto', backendMode: 'auto', benchmarkWinner: null };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.prefsFile, 'utf8'));
      return {
        gpuSelection: parsed.gpuSelection || 'auto',
        backendMode: parsed.backendMode || 'auto',
        benchmarkWinner: parsed.benchmarkWinner || null
      };
    } catch {
      return { gpuSelection: 'auto', backendMode: 'auto', benchmarkWinner: null };
    }
  }

  _savePrefs() {
    if (!this.prefsFile) return;
    fs.mkdirSync(path.dirname(this.prefsFile), { recursive: true });
    fs.writeFileSync(this.prefsFile, JSON.stringify(this.prefs, null, 2));
  }

  async detectGpus({ forceRefresh = false } = {}) {
    if (this.cachedGpus && !forceRefresh) return this.cachedGpus;
    if (this.platform !== 'win32') {
      this.cachedGpus = [];
      return this.cachedGpus;
    }

    try {
      const res = await this.execFn('powershell.exe', [
        '-NoProfile',
        '-Command',
        'Get-CimInstance Win32_VideoController | Select-Object Name, AdapterCompatibility, DriverVersion, AdapterRAM, Status | ConvertTo-Json -Compress'
      ]);
      this.cachedGpus = parseWin32GpusJson(res.stdout);
    } catch {
      this.cachedGpus = [];
    }
    return this.cachedGpus;
  }

  async probeTelemetry() {
    const gpus = await this.detectGpus();
    const hasNvidia = gpus.some(g => g.vendor === 'nvidia');
    let nvidia = null;
    if (hasNvidia && this.platform === 'win32') {
      try {
        const res = await this.execFn('nvidia-smi', [
          '--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu',
          '--format=csv,noheader,nounits'
        ]);
        const line = res.stdout.split(/\r?\n/)[0] || '';
        const parts = line.split(',').map(p => p.trim());
        if (parts.length >= 4) {
          nvidia = {
            name: parts[0],
            utilizationPct: Number(parts[1]) || 0,
            vramUsedMb: Number(parts[2]) || 0,
            vramTotalMb: Number(parts[3]) || 0,
            tempC: Number(parts[4]) || null
          };
        }
      } catch {
        nvidia = null;
      }
    }

    const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
    const freeRamMb = Math.round(os.freemem() / (1024 * 1024));
    return {
      gpus,
      nvidia,
      ram: {
        totalMb: totalRamMb,
        freeMb: freeRamMb,
        usedMb: totalRamMb - freeRamMb,
        usedPct: totalRamMb ? Math.round(((totalRamMb - freeRamMb) / totalRamMb) * 100) : 0
      },
      sampledAt: new Date().toISOString()
    };
  }

  async getState() {
    const gpus = await this.detectGpus();
    const choices = getAvailableGpuChoices(gpus);
    const backends = getSupportedBackends();
    const resolved = resolveEmulatorGpuLaunch({
      gpuSelection: this.prefs.gpuSelection,
      gpuMode: this.prefs.backendMode,
      gpus,
      benchmarkWinner: this.prefs.benchmarkWinner
    });

    return {
      gpus,
      choices,
      backends,
      gpuSelection: this.prefs.gpuSelection,
      backendMode: this.prefs.backendMode,
      benchmarkWinner: this.prefs.benchmarkWinner,
      resolved
    };
  }

  async setPreferences(patch = {}) {
    const gpus = await this.detectGpus();
    const choices = getAvailableGpuChoices(gpus);
    if (patch.gpuSelection !== undefined) {
      if (!choices.some(c => c.id === patch.gpuSelection)) {
        throw new Error(`GPU choice "${patch.gpuSelection}" is not available on this host.`);
      }
      this.prefs.gpuSelection = patch.gpuSelection;
    }
    if (patch.backendMode !== undefined) {
      const valid = new Set(['auto', 'host', 'angle', 'swiftshader']);
      if (!valid.has(patch.backendMode)) {
        throw new Error(`Unsupported GPU backend: ${patch.backendMode}`);
      }
      this.prefs.backendMode = patch.backendMode;
    }
    if (patch.benchmarkWinner !== undefined) {
      this.prefs.benchmarkWinner = patch.benchmarkWinner;
    }
    this._savePrefs();
    return this.getState();
  }
}

module.exports = {
  GpuSelectionEngine,
  parseWin32GpusJson,
  getAvailableGpuChoices,
  getSupportedBackends,
  resolveEmulatorGpuLaunch
};
