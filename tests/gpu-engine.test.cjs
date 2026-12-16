const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  GpuSelectionEngine,
  parseWin32GpusJson,
  getAvailableGpuChoices,
  getSupportedBackends,
  resolveEmulatorGpuLaunch
} = require('../electron/gpu-engine.cjs');

test('parseWin32GpusJson detects NVIDIA dedicated and AMD integrated GPUs accurately', () => {
  const raw = JSON.stringify([
    { Name: 'AMD Radeon(TM) Graphics', AdapterCompatibility: 'Advanced Micro Devices, Inc.', DriverVersion: '32.0.21036.1002', AdapterRAM: 536870912, Status: 'OK' },
    { Name: 'NVIDIA GeForce RTX 3050 Laptop GPU', AdapterCompatibility: 'NVIDIA', DriverVersion: '32.0.15.9184', AdapterRAM: 4293918720, Status: 'OK' }
  ]);
  const gpus = parseWin32GpusJson(raw);
  assert.equal(gpus.length, 2);
  assert.equal(gpus[0].vendor, 'amd');
  assert.equal(gpus[0].type, 'integrated');
  assert.equal(gpus[1].vendor, 'nvidia');
  assert.equal(gpus[1].type, 'dedicated');
  assert.ok(gpus[1].vramMb >= 4090);
});

test('getAvailableGpuChoices lists only detected GPUs plus Automatic and Software Fallback', () => {
  const gpus = parseWin32GpusJson(JSON.stringify([
    { Name: 'NVIDIA GeForce RTX 3050 Laptop GPU', AdapterCompatibility: 'NVIDIA', AdapterRAM: 4294967296, Status: 'OK' }
  ]));
  const choices = getAvailableGpuChoices(gpus);
  assert.equal(choices.length, 3);
  assert.equal(choices[0].id, 'auto');
  assert.equal(choices[1].label, 'NVIDIA GeForce RTX 3050 Laptop GPU');
  assert.equal(choices[2].id, 'software');
  assert.ok(getSupportedBackends().some(b => b.emulatorFlag === 'host'));
});

test('resolveEmulatorGpuLaunch chooses benchmark winner in auto mode, supports manual GPU switching, and falls back to SwiftShader', () => {
  const gpus = parseWin32GpusJson(JSON.stringify([
    { Name: 'AMD Radeon(TM) Graphics', AdapterCompatibility: 'AMD', AdapterRAM: 536870912, Status: 'OK' },
    { Name: 'NVIDIA GeForce RTX 3050 Laptop GPU', AdapterCompatibility: 'NVIDIA', AdapterRAM: 4294967296, Status: 'OK' }
  ]));

  const autoRes = resolveEmulatorGpuLaunch({
    gpuSelection: 'auto',
    gpuMode: 'auto',
    gpus,
    benchmarkWinner: { gpuId: gpus[1].id, backendId: 'host' }
  });
  assert.equal(autoRes.vendor, 'nvidia');
  assert.equal(autoRes.emulatorGpuFlag, 'host');
  assert.equal(autoRes.envPatch.SHIM_MCCOMMERCE, '0x00000001');

  const amdRes = resolveEmulatorGpuLaunch({ gpuSelection: gpus[0].id, gpuMode: 'host', gpus });
  assert.equal(amdRes.vendor, 'amd');
  assert.equal(amdRes.envPatch.SHIM_MCCOMMERCE, '0x00000000');

  const swFallback = resolveEmulatorGpuLaunch({ gpuSelection: 'auto', gpuMode: 'auto', gpus: [] });
  assert.equal(swFallback.emulatorGpuFlag, 'swiftshader_indirect');
  assert.equal(swFallback.hardwareAccelerated, false);
});

test('GpuSelectionEngine persists preferences and rejects unavailable GPU IDs', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-gpu-pref-'));
  try {
    const prefsFile = path.join(tmp, 'gpu-prefs.json');
    const engine = new GpuSelectionEngine({
      prefsFile,
      platform: 'win32',
      execFn: async file => {
        if (file === 'powershell.exe') {
          return {
            stdout: JSON.stringify([{ Name: 'NVIDIA GeForce RTX 3050 Laptop GPU', AdapterCompatibility: 'NVIDIA', AdapterRAM: 4294967296, Status: 'OK' }]),
            stderr: ''
          };
        }
        return { stdout: 'NVIDIA GeForce RTX 3050 Laptop GPU, 18, 256, 4096, 55', stderr: '' };
      }
    });

    const state1 = await engine.getState();
    assert.equal(state1.gpus.length, 1);
    await engine.setPreferences({ gpuSelection: state1.gpus[0].id, backendMode: 'host' });
    await assert.rejects(() => engine.setPreferences({ gpuSelection: 'non-existent-gpu' }), /not available/);

    const telem = await engine.probeTelemetry();
    assert.equal(telem.nvidia.utilizationPct, 18);
    assert.equal(telem.nvidia.vramUsedMb, 256);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
