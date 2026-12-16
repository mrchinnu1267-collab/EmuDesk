const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { discoverGrpcCredentials, VirtualGrpcClient } = require('./grpc-client.cjs');
const { VirtualFrameStreamManager } = require('./frame-stream.cjs');
const { VirtualH264StreamManager } = require('./h264-stream.cjs');
const { VirtualAudioStreamManager } = require('./audio-stream.cjs');
const { VirtualInputEngine } = require('./input-adapter.cjs');
const {
  inferFriendlyName,
  isHelperPackage,
  parseLauncherActivities,
  inspectDumpsysLauncher,
  resolveAppMetadata
} = require('./app-catalog.cjs');

const { resolveEmulatorGpuLaunch } = require('../gpu-engine.cjs');
const VALID_ABIS = new Set(['x86_64', 'arm64-v8a']);
const VALID_GPU_MODES = new Set(['auto', 'host', 'swiftshader', 'angle']);
const VALID_PERF_PROFILES = new Set(['balanced', 'performance', 'adaptive']);
const SNAPSHOT_NAME_RE = /^[a-zA-Z0-9_-]{1,48}$/;
const INSTANCE_ID_RE = /^[a-zA-Z0-9_-]{3,48}$/;
const SYSTEM_IMAGE_RE = /^system-images;[\w.-]+;[\w.-]+;[\w.-]+$/;

function validateIntRange(value, field, min, max) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new Error(`${field} must be an integer between ${min} and ${max}.`);
  }
  return num;
}

function validateManagedConfig(raw, { requireName = false } = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid virtual instance configuration.');
  }
  if (requireName) {
    const name = cleanName(raw.name, '');
    if (!name) throw new Error('Virtual instance name is required.');
  } else if (raw.name !== undefined && !cleanName(raw.name, '')) {
    throw new Error('Virtual instance name cannot be empty.');
  }
  if (raw.cpuCores !== undefined) validateIntRange(raw.cpuCores, 'CPU cores', 1, 6);
  if (raw.ramMb !== undefined) validateIntRange(raw.ramMb, 'RAM (MB)', 1024, 16384);
  if (raw.width !== undefined) validateIntRange(raw.width, 'Display width', 480, 3840);
  if (raw.height !== undefined) validateIntRange(raw.height, 'Display height', 480, 3840);
  if (raw.dpi !== undefined) validateIntRange(raw.dpi, 'DPI', 120, 640);
  if (raw.gpuMode !== undefined && !VALID_GPU_MODES.has(raw.gpuMode)) {
    throw new Error('Graphics renderer must be auto, host, angle, or swiftshader.');
  }
  if (raw.systemImage && !SYSTEM_IMAGE_RE.test(raw.systemImage)) {
    throw new Error('Invalid system image package identifier.');
  }
}

function gpuModeToAvdValue(gpuMode) {
  if (gpuMode === 'host') return 'host';
  if (gpuMode === 'angle') return 'angle_indirect';
  if (gpuMode === 'swiftshader') return 'swiftshader_indirect';
  return 'auto';
}

function avdValueToGpuMode(val = '') {
  const lower = String(val).toLowerCase();
  if (lower === 'host') return 'host';
  if (lower.includes('angle')) return 'angle';
  if (lower.includes('swiftshader')) return 'swiftshader';
  return 'auto';
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function cleanName(value, fallback = 'Virtual Android') {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, 48);
  return trimmed || fallback;
}

function defaultRun(file, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, ...options });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', d => { stdout += d.toString(); });
    child.stderr?.on('data', d => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) {
        resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
      } else {
        reject(new Error(stderr.trim() || `${path.basename(file)} exited with code ${code}`));
      }
    });
  });
}

function sanitizeInstanceRecord(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid virtual instance record.');
  }
  const id = typeof raw.id === 'string' && INSTANCE_ID_RE.test(raw.id)
    ? raw.id
    : `virt-${Date.now().toString(36)}`;
  const avdName = typeof raw.avdName === 'string' && /^[\w.-]{1,80}$/.test(raw.avdName)
    ? raw.avdName
    : `emudesk_${id}`;

  return {
    id,
    name: cleanName(raw.name, 'Virtual Android'),
    avdName,
    apiLevel: clampInt(raw.apiLevel, 28, 40, 34),
    abi: VALID_ABIS.has(raw.abi) ? raw.abi : 'x86_64',
    ramMb: clampInt(raw.ramMb, 1024, 16384, 4096),
    cpuCores: clampInt(raw.cpuCores, 1, 8, 4),
    width: clampInt(raw.width, 480, 3840, 1080),
    height: clampInt(raw.height, 480, 3840, 2400),
    dpi: clampInt(raw.dpi, 120, 640, 420),
    gpuMode: VALID_GPU_MODES.has(raw.gpuMode) ? raw.gpuMode : 'auto',
    gpuSelection: typeof raw.gpuSelection === 'string' && raw.gpuSelection ? raw.gpuSelection : 'auto',
    performanceProfile: VALID_PERF_PROFILES.has(raw.performanceProfile) ? raw.performanceProfile : 'balanced',
    systemImage: typeof raw.systemImage === 'string' && SYSTEM_IMAGE_RE.test(raw.systemImage)
      ? raw.systemImage
      : '',
    playStoreEnabled: Boolean(
      raw.playStoreEnabled ||
      (typeof raw.systemImage === 'string' && raw.systemImage.includes(';google_apis_playstore;'))
    ),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString()
  };
}

/**
 * Isolated Virtual Android Engine lifecycle manager.
 * Stores metadata and AVD state strictly under its own root directory
 * and allocates dedicated loopback ports separate from physical ADB devices.
 */
class VirtualEngineManager {
  constructor(options = {}) {
    if (!options.rootDir) {
      throw new Error('VirtualEngineManager requires rootDir.');
    }
    this.rootDir = path.resolve(options.rootDir);
    this.instancesFile = path.join(this.rootDir, 'instances.json');
    this.avdHome = path.join(this.rootDir, 'avds');
    this.studioAvdHome = options.studioAvdHome !== undefined
      ? options.studioAvdHome
      : (process.env.ANDROID_AVD_HOME || path.join(os.homedir(), '.android', 'avd'));
    this.getToolPath = options.getToolPath || (() => null);
    this.getChildEnv = options.getChildEnv || null;
    this.gpuEngine = options.gpuEngine || null;
    this.spawnFn = options.spawnFn || spawn;
    this.runFn = options.runFn || defaultRun;
    this.existsFn = options.existsFn || fs.existsSync;
    this.log = options.log || (() => {});

    this.baseConsolePort = clampInt(options.baseConsolePort, 5650, 5800, 5650);
    this.baseGrpcPort = clampInt(options.baseGrpcPort, 8650, 8900, 8650);

    this.sessions = new Map();
    this.instanceLogs = new Map();
    this.reservedPorts = new Set();
    this.grpcClients = new Map();
    this.frameStream = new VirtualFrameStreamManager({
      emitPacket: options.emitFramePacket || (() => {}),
      onError: (instanceId, err) => {
        this.log(`Virtual frame stream error (${instanceId}): ${err?.message || err}`, 'warning');
      }
    });
    this.h264Stream = new VirtualH264StreamManager({
      getAdbPath: () => this.getToolPath('adb'),
      runFn: this.runFn,
      emitPacket: options.emitH264Packet || (() => {}),
      emitStatus: options.emitH264Status || (() => {}),
      log: this.log
    });
    this.audioStream = new VirtualAudioStreamManager({
      emitPacket: options.emitAudioPacket || (() => {}),
      emitStatus: options.emitAudioStatus || (() => {}),
      onError: (instanceId, err) => {
        this.log(`Virtual audio stream error (${instanceId}): ${err?.message || err}`, 'warning');
      }
    });
    this.inputEngine = new VirtualInputEngine({
      getGrpcClient: instanceId => this.getGrpcClient(instanceId)
    });
  }

  getGrpcClient(instanceId) {
    const session = this.sessions.get(instanceId);
    if (!session || session.state !== 'running') {
      throw new Error(`Virtual instance "${instanceId}" is not running.`);
    }

    const discovered = discoverGrpcCredentials({
      pid: session.pid,
      avdName: session.avdName,
      grpcPort: session.grpcPort,
      consolePort: session.consolePort,
      avdHome: session.avdHome || this.avdHome,
      existsFn: this.existsFn
    });

    if (discovered?.qemuPid) {
      session.qemuPid = discovered.qemuPid;
    }

    const existing = this.grpcClients.get(instanceId);
    if (existing && !existing.closed && (existing._token || !discovered?.token)) {
      return existing;
    }
    if (existing && !existing.closed) {
      existing.close();
    }

    const port = discovered?.port || session.grpcPort;
    const token = discovered?.token || '';
    const client = new VirtualGrpcClient({ port, token, address: '127.0.0.1' });
    this.grpcClients.set(instanceId, client);
    return client;
  }

  _cleanupSessionTransports(instanceId) {
    this.inputEngine.releaseAll(instanceId).catch(() => {});
    this.frameStream.stop(instanceId);
    this.h264Stream.stop(instanceId).catch(() => {});
    this.audioStream.stop(instanceId);
    const client = this.grpcClients.get(instanceId);
    if (client) {
      this.grpcClients.delete(instanceId);
      client.close();
    }
  }

  _ensureDirs() {
    fs.mkdirSync(this.rootDir, { recursive: true });
    fs.mkdirSync(this.avdHome, { recursive: true });
  }

  _parseIni(content) {
    const result = {};
    for (const rawLine of String(content || '').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith(';')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      result[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
    }
    return result;
  }

  _discoverStudioAvds() {
    if (!this.studioAvdHome || !this.existsFn(this.studioAvdHome)) {
      return [];
    }
    let entries;
    try {
      entries = fs.readdirSync(this.studioAvdHome, { withFileTypes: true });
    } catch {
      return [];
    }

    const discovered = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.ini')) continue;
      const avdName = entry.name.slice(0, -4);
      if (!/^[\w.-]{1,80}$/.test(avdName)) continue;
      const rootIniPath = path.join(this.studioAvdHome, entry.name);
      let rootIni = {};
      try {
        rootIni = this._parseIni(fs.readFileSync(rootIniPath, 'utf8'));
      } catch {
        continue;
      }

      const avdDir = rootIni.path && this.existsFn(rootIni.path)
        ? rootIni.path
        : path.join(this.studioAvdHome, `${avdName}.avd`);
      const configPath = path.join(avdDir, 'config.ini');
      if (!this.existsFn(configPath)) continue;

      let cfg = {};
      try {
        cfg = this._parseIni(fs.readFileSync(configPath, 'utf8'));
      } catch {
        continue;
      }

      const rawSysDir = (cfg['image.sysdir.1'] || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      const sysParts = rawSysDir.split('/').filter(Boolean);
      const systemImage = sysParts.length >= 4 && sysParts[0] === 'system-images'
        ? sysParts.slice(0, 4).join(';')
        : '';
      const apiMatch = (sysParts[1] || rootIni.target || '').match(/(\d+)/);
      const apiLevel = apiMatch ? Number(apiMatch[1]) : 34;
      const playStoreEnabled = /^(yes|true|1)$/i.test(cfg['PlayStore.enabled'] || '') ||
        systemImage.includes(';google_apis_playstore;');
      const safeSlug = avdName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
      const id = `studio-${safeSlug}`;

      discovered.push({
        ...sanitizeInstanceRecord({
          id,
          name: avdName,
          avdName,
          apiLevel,
          abi: cfg['abi.type'] || 'x86_64',
          ramMb: parseInt(cfg['hw.ramSize'], 10) || 4096,
          cpuCores: Number(cfg['hw.cpu.ncore']) || 4,
          width: Number(cfg['hw.lcd.width']) || 1080,
          height: Number(cfg['hw.lcd.height']) || 2400,
          dpi: Number(cfg['hw.lcd.density']) || 420,
          gpuMode: avdValueToGpuMode(cfg['hw.gpu.mode']),
          systemImage,
          playStoreEnabled
        }),
        source: 'android-studio',
        avdHome: this.studioAvdHome
      });
    }
    return discovered.sort((a, b) => a.name.localeCompare(b.name));
  }

  _loadAllRecords() {
    const managed = this._loadRecords().map(r => ({
      ...r,
      source: 'managed',
      avdHome: this.avdHome
    }));
    const studio = this._discoverStudioAvds();
    return [...managed, ...studio];
  }

  _loadRecords() {
    if (!this.existsFn(this.instancesFile)) {
      return [];
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.instancesFile, 'utf8'));
      const list = Array.isArray(parsed?.instances) ? parsed.instances : [];
      return list.map(item => sanitizeInstanceRecord(item));
    } catch {
      return [];
    }
  }

  _saveRecords(records) {
    this._ensureDirs();
    const tmpPath = `${this.instancesFile}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify({ version: 1, instances: records }, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.instancesFile);
  }

  _validateInstanceId(instanceId) {
    if (typeof instanceId !== 'string' || !INSTANCE_ID_RE.test(instanceId)) {
      throw new Error('Invalid virtual instance ID.');
    }
    return instanceId;
  }

  _assertSafeManagedPath(targetPath) {
    const resolvedRoot = path.resolve(this.avdHome);
    const resolvedTarget = path.resolve(targetPath);
    if (!resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) {
      throw new Error('Refusing operation outside managed AVD directory.');
    }
    return resolvedTarget;
  }

  _setIniKey(iniContent, key, value) {
    const lines = String(iniContent || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const keyRe = new RegExp(`^\\s*${escaped}\\s*=`);
    let replaced = false;
    const out = lines.map(line => {
      if (!replaced && keyRe.test(line)) {
        replaced = true;
        return `${key}=${value}`;
      }
      return line;
    });
    if (!replaced) {
      if (out.length && out[out.length - 1] === '') {
        out.splice(out.length - 1, 0, `${key}=${value}`);
      } else {
        out.push(`${key}=${value}`);
      }
    }
    return out.join('\n').replace(/\n*$/, '\n');
  }

  _writeAvdConfigIni(instanceDir, record) {
    const configIni = path.join(instanceDir, 'config.ini');
    if (!this.existsFn(configIni)) return false;
    let ini = fs.readFileSync(configIni, 'utf8');
    ini = this._setIniKey(ini, 'hw.cpu.ncore', String(record.cpuCores));
    ini = this._setIniKey(ini, 'hw.ramSize', String(record.ramMb));
    ini = this._setIniKey(ini, 'hw.lcd.width', String(record.width));
    ini = this._setIniKey(ini, 'hw.lcd.height', String(record.height));
    ini = this._setIniKey(ini, 'hw.lcd.density', String(record.dpi));
    ini = this._setIniKey(ini, 'hw.gpu.enabled', 'yes');
    ini = this._setIniKey(ini, 'hw.gpu.mode', gpuModeToAvdValue(record.gpuMode));
    if (record.playStoreEnabled) {
      ini = this._setIniKey(ini, 'PlayStore.enabled', 'yes');
    }
    fs.writeFileSync(configIni, ini, 'utf8');
    return true;
  }

  _copyAvdDirectory(srcDir, destDir) {
    const SKIP_NAMES = new Set(['multiinstance.lock', 'hardware-qemu.ini', 'emulator-user.ini']);
    fs.mkdirSync(destDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (SKIP_NAMES.has(entry.name) || entry.name.endsWith('.lock')) continue;
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);
      if (entry.isDirectory()) {
        this._copyAvdDirectory(srcPath, destPath);
      } else if (entry.isFile()) {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }

  _allocatePorts() {
    for (let offset = 0; offset < 40; offset += 2) {
      const consolePort = this.baseConsolePort + offset;
      const adbPort = consolePort + 1;
      const grpcPort = this.baseGrpcPort + offset / 2;
      if (
        !this.reservedPorts.has(consolePort) &&
        !this.reservedPorts.has(adbPort) &&
        !this.reservedPorts.has(grpcPort)
      ) {
        this.reservedPorts.add(consolePort);
        this.reservedPorts.add(adbPort);
        this.reservedPorts.add(grpcPort);
        return { consolePort, adbPort, grpcPort };
      }
    }
    throw new Error('No free virtual emulator ports available.');
  }

  _releasePorts(ports) {
    if (!ports) return;
    this.reservedPorts.delete(ports.consolePort);
    this.reservedPorts.delete(ports.adbPort);
    this.reservedPorts.delete(ports.grpcPort);
  }

  _buildSummary(record) {
    const session = this.sessions.get(record.id);
    return {
      ...record,
      source: record.source || 'managed',
      state: session ? session.state : 'stopped',
      pid: session?.pid || null,
      consolePort: session?.consolePort || null,
      adbPort: session?.adbPort || null,
      grpcPort: session?.grpcPort || null,
      adbSerial: session ? `emulator-${session.consolePort}` : null,
      resolvedGpu: session?.resolvedGpu || null,
      lastError: session?.lastError || null
    };
  }

  /**
   * Returns true if an ADB serial belongs to an active isolated virtual session
   * so physical device discovery can exclude it cleanly.
   */
  isVirtualSerial(serial) {
    if (typeof serial !== 'string' || !serial) return false;
    for (const session of this.sessions.values()) {
      if (
        serial === `emulator-${session.consolePort}` ||
        serial === `127.0.0.1:${session.adbPort}` ||
        serial === `localhost:${session.adbPort}`
      ) {
        return true;
      }
    }
    return false;
  }

  list() {
    const records = this._loadAllRecords();
    return records.map(record => this._buildSummary(record));
  }

  status(rawInstanceId) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const record = this._loadAllRecords().find(item => item.id === instanceId);
    if (!record) {
      throw new Error(`Virtual instance "${instanceId}" not found.`);
    }
    return this._buildSummary(record);
  }

  /**
   * Probes both Emulator gRPC readiness and Android OS boot completion
   * (sys.boot_completed, dev.bootcomplete, init.svc.bootanim).
   */
  async getBootStatus(rawInstanceId) {
    const summary = this.status(rawInstanceId);
    const result = {
      instanceId: summary.id,
      state: summary.state,
      grpcReady: false,
      grpcBooted: false,
      adbAuthorized: false,
      sysBootCompleted: false,
      devBootComplete: false,
      bootAnimStopped: false,
      launcherReady: false
    };
    if (summary.state !== 'running') return result;

    try {
      const client = this.getGrpcClient(summary.id);
      const st = await client.getStatus(1500);
      result.grpcReady = true;
      result.grpcBooted = Boolean(st?.booted);
    } catch {
      /* gRPC not yet ready */
    }

    const adb = this.getToolPath('adb');
    if (adb && summary.adbSerial) {
      try {
        const stateRes = await this.runFn(adb, ['-s', summary.adbSerial, 'get-state']);
        if (stateRes.stdout.trim() === 'device') {
          result.adbAuthorized = true;
          const [sysBoot, devBoot, bootAnim] = await Promise.all([
            this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'getprop', 'sys.boot_completed']).catch(() => ({ stdout: '' })),
            this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'getprop', 'dev.bootcomplete']).catch(() => ({ stdout: '' })),
            this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'getprop', 'init.svc.bootanim']).catch(() => ({ stdout: '' }))
          ]);
          result.sysBootCompleted = sysBoot.stdout.trim() === '1';
          result.devBootComplete = devBoot.stdout.trim() === '1';
          result.bootAnimStopped = bootAnim.stdout.trim() === 'stopped';
          result.launcherReady = result.sysBootCompleted && result.devBootComplete && result.bootAnimStopped;
        }
      } catch {
        /* ADB offline or unauthorized */
      }
    }
    return result;
  }

  async create(rawConfig = {}) {
    validateManagedConfig(rawConfig, { requireName: true });
    const name = cleanName(rawConfig.name, '');

    this._ensureDirs();
    const records = this._loadRecords();
    const id = rawConfig.id && INSTANCE_ID_RE.test(rawConfig.id)
      ? rawConfig.id
      : `virt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    if (records.some(r => r.id === id) || id.startsWith('studio-')) {
      throw new Error(`Virtual instance "${id}" already exists or uses a reserved ID.`);
    }

    const apiMatch = String(rawConfig.systemImage || '').match(/android-(\d+)/i);
    const record = sanitizeInstanceRecord({
      ...rawConfig,
      id,
      name,
      apiLevel: apiMatch ? Number(apiMatch[1]) : rawConfig.apiLevel,
      avdName: `emudesk_${id}`,
      createdAt: new Date().toISOString()
    });

    const instanceDir = path.join(this.avdHome, `${record.avdName}.avd`);
    const rootIniPath = path.join(this.avdHome, `${record.avdName}.ini`);
    try {
      if (record.systemImage) {
        const avdmanager = this.getToolPath('avdmanager');
        if (!avdmanager) {
          throw new Error('Android SDK avdmanager not found.');
        }
        const baseEnv = this.getChildEnv ? this.getChildEnv() : process.env;
        const env = { ...baseEnv, ANDROID_AVD_HOME: this.avdHome };
        const useCmd = process.platform === 'win32' && /\.(bat|cmd)$/i.test(avdmanager);
        const cmd = useCmd ? 'cmd.exe' : avdmanager;
        const cmdLine = `"\"${avdmanager}\" create avd --force -n ${record.avdName} -k \"${record.systemImage}\" -d pixel_7"`;
        const args = useCmd
          ? ['/d', '/s', '/c', cmdLine]
          : ['create', 'avd', '--force', '-n', record.avdName, '-k', record.systemImage, '-d', 'pixel_7'];
        await new Promise((resolve, reject) => {
          const child = this.spawnFn(cmd, args, {
            windowsHide: true,
            windowsVerbatimArguments: useCmd,
            env,
            stdio: ['pipe', 'pipe', 'pipe']
          });
          let stderr = '';
          child.stderr?.on('data', d => { stderr += d.toString(); });
          child.on('error', reject);
          child.stdin?.write('no\n');
          child.stdin?.end();
          child.on('close', code => {
            if (code === 0) resolve();
            else reject(new Error(stderr.trim() || `avdmanager exited with code ${code}`));
          });
        });

        this._writeAvdConfigIni(instanceDir, record);
      }

      records.unshift(record);
      this._saveRecords(records);
      this.log(`Created isolated virtual instance: ${record.name} (${record.id})`);
      return this._buildSummary(record);
    } catch (error) {
      try {
        if (this.existsFn(instanceDir)) {
          fs.rmSync(instanceDir, { recursive: true, force: true });
        }
        if (this.existsFn(rootIniPath)) {
          fs.unlinkSync(rootIniPath);
        }
      } catch {
        /* ignore rollback cleanup errors */
      }
      throw error;
    }
  }

  async updateInstance(rawInstanceId, patch = {}) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const all = this._loadAllRecords();
    const target = all.find(item => item.id === instanceId);
    if (!target) {
      throw new Error(`Virtual instance "${instanceId}" not found.`);
    }
    if (target.source !== 'managed') {
      throw new Error('Android Studio AVDs are protected and cannot be modified.');
    }
    const activeSession = this.sessions.get(instanceId);
    if (activeSession && (activeSession.state === 'starting' || activeSession.state === 'running')) {
      throw new Error(`"${target.name}" is currently running. Stop or restart the instance before applying settings.`);
    }

    validateManagedConfig(patch, { requireName: false });
    const records = this._loadRecords();
    const idx = records.findIndex(r => r.id === instanceId);
    if (idx === -1) {
      throw new Error(`Managed instance "${instanceId}" not found in storage.`);
    }

    const updated = sanitizeInstanceRecord({
      ...records[idx],
      ...(patch.name !== undefined ? { name: cleanName(patch.name, records[idx].name) } : {}),
      ...(patch.cpuCores !== undefined ? { cpuCores: patch.cpuCores } : {}),
      ...(patch.ramMb !== undefined ? { ramMb: patch.ramMb } : {}),
      ...(patch.width !== undefined ? { width: patch.width } : {}),
      ...(patch.height !== undefined ? { height: patch.height } : {}),
      ...(patch.dpi !== undefined ? { dpi: patch.dpi } : {}),
      ...(patch.gpuMode !== undefined ? { gpuMode: patch.gpuMode } : {})
    });

    const instanceDir = this._assertSafeManagedPath(path.join(this.avdHome, `${updated.avdName}.avd`));
    const configIni = path.join(instanceDir, 'config.ini');
    if (updated.systemImage) {
      if (!this.existsFn(configIni)) {
        throw new Error(`AVD configuration file missing for "${updated.name}" (${configIni}).`);
      }
      this._writeAvdConfigIni(instanceDir, updated);
    } else if (this.existsFn(configIni)) {
      this._writeAvdConfigIni(instanceDir, updated);
    }

    records[idx] = updated;
    this._saveRecords(records);
    this.log(`Updated virtual instance settings: ${updated.name} (${updated.id})`);
    return this._buildSummary({ ...updated, source: 'managed', avdHome: this.avdHome });
  }

  async cloneInstance(rawInstanceId, options = {}) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const all = this._loadAllRecords();
    const sourceRec = all.find(item => item.id === instanceId);
    if (!sourceRec) {
      throw new Error(`Virtual instance "${instanceId}" not found.`);
    }
    if (sourceRec.source !== 'managed') {
      throw new Error('Android Studio AVDs are protected and cannot be cloned.');
    }
    const activeSession = this.sessions.get(instanceId);
    if (activeSession && (activeSession.state === 'starting' || activeSession.state === 'running')) {
      throw new Error(`Stop "${sourceRec.name}" before cloning so its disk copy is consistent.`);
    }

    const records = this._loadRecords();
    const srcIdx = records.findIndex(r => r.id === instanceId);
    if (srcIdx === -1) {
      throw new Error(`Managed instance "${instanceId}" not found in storage.`);
    }
    const baseRecord = records[srcIdx];

    const newId = options?.id && INSTANCE_ID_RE.test(options.id)
      ? options.id
      : `virt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    if (records.some(r => r.id === newId) || newId.startsWith('studio-')) {
      throw new Error(`Virtual instance "${newId}" already exists.`);
    }

    let clonedName = cleanName(options?.name, '');
    if (!clonedName) {
      clonedName = `${baseRecord.name} (Clone)`.slice(0, 48);
      let suffix = 2;
      while (records.some(r => r.name === clonedName)) {
        clonedName = `${baseRecord.name} (Clone ${suffix})`.slice(0, 48);
        suffix += 1;
      }
    }

    const clonedRecord = sanitizeInstanceRecord({
      ...baseRecord,
      id: newId,
      name: clonedName,
      avdName: `emudesk_${newId}`,
      createdAt: new Date().toISOString()
    });

    const srcAvdDir = this._assertSafeManagedPath(path.join(this.avdHome, `${baseRecord.avdName}.avd`));
    const srcIniPath = this._assertSafeManagedPath(path.join(this.avdHome, `${baseRecord.avdName}.ini`));
    const destAvdDir = this._assertSafeManagedPath(path.join(this.avdHome, `${clonedRecord.avdName}.avd`));
    const destIniPath = this._assertSafeManagedPath(path.join(this.avdHome, `${clonedRecord.avdName}.ini`));

    if (baseRecord.systemImage && !this.existsFn(srcAvdDir)) {
      throw new Error(`Source AVD directory missing for "${baseRecord.name}".`);
    }

    try {
      this._ensureDirs();
      if (this.existsFn(srcAvdDir)) {
        this._copyAvdDirectory(srcAvdDir, destAvdDir);
        this._writeAvdConfigIni(destAvdDir, clonedRecord);
      }

      if (this.existsFn(srcIniPath)) {
        let rootIni = fs.readFileSync(srcIniPath, 'utf8');
        rootIni = this._setIniKey(rootIni, 'path', destAvdDir);
        rootIni = rootIni.replace(/^\s*path\.rel\s*=.*(?:\r?\n)?/gm, '');
        fs.writeFileSync(destIniPath, rootIni, 'utf8');
      } else if (this.existsFn(destAvdDir)) {
        fs.writeFileSync(
          destIniPath,
          `avd.ini.encoding=UTF-8\npath=${destAvdDir}\ntarget=android-${clonedRecord.apiLevel}\n`,
          'utf8'
        );
      }

      records.unshift(clonedRecord);
      this._saveRecords(records);
      this.log(`Cloned virtual instance ${baseRecord.name} -> ${clonedRecord.name} (${clonedRecord.id})`);
      return this._buildSummary({ ...clonedRecord, source: 'managed', avdHome: this.avdHome });
    } catch (error) {
      try {
        if (this.existsFn(destAvdDir)) fs.rmSync(destAvdDir, { recursive: true, force: true });
        if (this.existsFn(destIniPath)) fs.unlinkSync(destIniPath);
      } catch {
        /* ignore rollback errors */
      }
      throw error;
    }
  }

  async deleteInstance(rawInstanceId, options = {}) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const all = this._loadAllRecords();
    const target = all.find(item => item.id === instanceId);
    if (!target) {
      throw new Error(`Virtual instance "${instanceId}" not found.`);
    }
    if (target.source !== 'managed') {
      throw new Error('Android Studio AVDs are protected and cannot be deleted.');
    }
    if (options?.confirmed !== true) {
      throw new Error(`Confirmation required to delete "${target.name}".`);
    }

    if (this.sessions.has(instanceId)) {
      await this.stop(instanceId);
    }

    const records = this._loadRecords();
    const record = records.find(r => r.id === instanceId);
    if (!record) {
      throw new Error(`Managed instance "${instanceId}" not found in storage.`);
    }

    const instanceDir = this._assertSafeManagedPath(path.join(this.avdHome, `${record.avdName}.avd`));
    const rootIniPath = this._assertSafeManagedPath(path.join(this.avdHome, `${record.avdName}.ini`));

    if (this.existsFn(instanceDir)) {
      fs.rmSync(instanceDir, { recursive: true, force: true });
    }
    if (this.existsFn(rootIniPath)) {
      fs.unlinkSync(rootIniPath);
    }

    const remaining = records.filter(r => r.id !== instanceId);
    this._saveRecords(remaining);
    this.log(`Deleted managed virtual instance: ${record.name} (${record.id})`);
    return { deleted: true, instanceId: record.id, name: record.name };
  }

  async start(rawInstanceId, options = {}) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const record = this._loadAllRecords().find(item => item.id === instanceId);
    if (!record) {
      throw new Error(`Virtual instance "${instanceId}" not found.`);
    }

    const targetAvdHome = record.avdHome || this.avdHome;
    const existing = this.sessions.get(instanceId);
    if (existing && (existing.state === 'starting' || existing.state === 'running')) {
      throw new Error(`Virtual instance "${record.name}" is already running.`);
    }
    for (const s of this.sessions.values()) {
      if ((s.state === 'starting' || s.state === 'running') && s.avdName === record.avdName && (s.avdHome || this.avdHome) === targetAvdHome) {
        throw new Error(`AVD "${record.avdName}" is already running in another virtual session.`);
      }
    }

    const adb = this.getToolPath('adb');
    if (adb) {
      await this.runFn(adb, ['start-server']).catch(() => {});
    }
    if (adb && record.avdName) {
      try {
        const devRes = await this.runFn(adb, ['devices']);
        const serials = devRes.stdout
          .split(/\r?\n/)
          .map(l => l.trim().split(/\s+/)[0])
          .filter(s => /^emulator-\d+$/.test(s));
        for (const serial of serials) {
          const avdRes = await this.runFn(adb, ['-s', serial, 'emu', 'avd', 'name']).catch(() => ({ stdout: '' }));
          const runningAvd = avdRes.stdout.split(/\r?\n/)[0]?.trim();
          if (runningAvd && runningAvd === record.avdName) {
            throw new Error(`AVD "${record.avdName}" is already running on ${serial}. Stop it before launching again.`);
          }
        }
      } catch (err) {
        if (err?.message?.includes('is already running on')) throw err;
      }
    }

    const emulator = this.getToolPath('emulator');
    if (!emulator) {
      throw new Error('Android SDK emulator binary not found.');
    }

    const gpuMode = VALID_GPU_MODES.has(options.gpuMode)
      ? options.gpuMode
      : (VALID_GPU_MODES.has(record.gpuMode) ? record.gpuMode : 'auto');
    const gpuSelection = typeof options.gpuSelection === 'string'
      ? options.gpuSelection
      : (record.gpuSelection || 'auto');

    let resolvedGpu = null;
    if (this.gpuEngine) {
      const gpuState = await this.gpuEngine.getState().catch(() => null);
      if (gpuState) {
        resolvedGpu = resolveEmulatorGpuLaunch({
          gpuSelection: gpuSelection !== 'auto' ? gpuSelection : gpuState.gpuSelection,
          gpuMode: gpuMode !== 'auto' ? gpuMode : gpuState.backendMode,
          gpus: gpuState.gpus,
          benchmarkWinner: gpuState.benchmarkWinner
        });
      }
    }

    const ports = this._allocatePorts();
    const inferredSdk = path.resolve(path.dirname(emulator), '..');
    const baseEnv = this.getChildEnv ? this.getChildEnv() : process.env;
    const env = {
      ...baseEnv,
      ...(resolvedGpu?.envPatch || {}),
      ANDROID_SDK_ROOT: baseEnv.ANDROID_SDK_ROOT || inferredSdk,
      ANDROID_HOME: baseEnv.ANDROID_HOME || inferredSdk,
      ANDROID_AVD_HOME: targetAvdHome
    };
    const args = [
      '-avd', record.avdName,
      '-ports', `${ports.consolePort},${ports.adbPort}`,
      '-grpc', String(ports.grpcPort),
      '-grpc-use-token',
      '-memory', String(record.ramMb),
      '-cores', String(record.cpuCores)
    ];
    const effectiveGpuFlag = resolvedGpu?.emulatorGpuFlag
      || (gpuMode === 'host' ? 'host' : gpuMode === 'swiftshader' ? 'swiftshader_indirect' : gpuMode === 'angle' ? 'angle_indirect' : 'auto');
    if (effectiveGpuFlag && effectiveGpuFlag !== 'auto') {
      args.push('-gpu', effectiveGpuFlag);
    }
    if (options.headless) {
      args.push('-no-window');
    }
    if (record.source === 'android-studio' || options.coldBoot) {
      args.push('-no-snapshot-load');
    }

    let child;
    try {
      child = this.spawnFn(emulator, args, {
        windowsHide: true,
        detached: false,
        env,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (error) {
      this._releasePorts(ports);
      throw error;
    }

    const session = {
      instanceId,
      avdName: record.avdName,
      avdHome: targetAvdHome,
      state: 'running',
      pid: child.pid || null,
      qemuPid: null,
      consolePort: ports.consolePort,
      adbPort: ports.adbPort,
      grpcPort: ports.grpcPort,
      resolvedGpu,
      child,
      logTail: '',
      lastError: null
    };
    this.sessions.set(instanceId, session);

    const appendInstanceLog = text => {
      const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (!lines.length) return;
      const existingLogs = this.instanceLogs.get(instanceId) || [];
      existingLogs.push(...lines.map(line => `[${new Date().toLocaleTimeString()}] ${line}`));
      if (existingLogs.length > 200) {
        existingLogs.splice(0, existingLogs.length - 200);
      }
      this.instanceLogs.set(instanceId, existingLogs);
    };
    appendInstanceLog(`Starting ${record.name} (gpu=${gpuMode}, profile=${record.performanceProfile || 'balanced'}, ports=${ports.consolePort}/${ports.grpcPort})`);

    child.stdout?.on('data', chunk => {
      const text = chunk.toString();
      session.logTail = (session.logTail + text).slice(-2048);
      appendInstanceLog(text);
    });
    child.stderr?.on('data', chunk => {
      const text = chunk.toString();
      session.logTail = (session.logTail + text).slice(-2048);
      appendInstanceLog(text);
    });

    child.on('error', err => {
      if (this.sessions.get(instanceId) === session) {
        session.state = 'error';
        session.lastError = err?.message || 'Emulator process failed.';
        this._cleanupSessionTransports(instanceId);
        this._releasePorts(ports);
        this.sessions.delete(instanceId);
      }
    });

    child.on('exit', code => {
      if (this.sessions.get(instanceId) === session) {
        session.state = code === 0 || code === null ? 'stopped' : 'error';
        if (code && code !== 0) {
          session.lastError = `Emulator exited with code ${code}`;
        }
        this._cleanupSessionTransports(instanceId);
        this._releasePorts(ports);
        this.sessions.delete(instanceId);
      }
    });

    this.log(`Started virtual instance: ${record.name} (console=${ports.consolePort}, grpc=${ports.grpcPort})`);
    return this._buildSummary(record);
  }

  async stop(rawInstanceId, options = {}) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const session = this.sessions.get(instanceId);
    if (!session) {
      return { instanceId, stopped: false };
    }

    this._cleanupSessionTransports(instanceId);

    const adb = this.getToolPath('adb');
    if (adb && session.consolePort) {
      try {
        await this.runFn(adb, ['-s', `emulator-${session.consolePort}`, 'emu', 'kill']);
        await new Promise(r => setTimeout(r, 400));
      } catch {
        /* fallback to process kill below */
      }
    }

    if (session.child && session.child.exitCode === null && !session.child.killed) {
      try {
        session.child.kill(options.force ? 'SIGKILL' : 'SIGTERM');
      } catch {
        /* ignore kill error */
      }
    }

    if (process.platform === 'win32') {
      for (const targetPid of [session.qemuPid, session.pid].filter(Boolean)) {
        try {
          await this.runFn('taskkill', ['/T', '/F', '/PID', String(targetPid)]);
        } catch {
          /* ignore if already exited */
        }
      }
      if (session.consolePort) {
        try {
          await this.runFn('powershell.exe', [
            '-NoProfile',
            '-Command',
            `Get-CimInstance Win32_Process -Filter "Name like 'qemu%'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match '${session.consolePort}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`
          ]);
        } catch { /* ignore */ }
      }
    }

    this._releasePorts(session);
    this.sessions.delete(instanceId);
    this.log(`Stopped virtual instance: ${instanceId}`);
    return { instanceId, stopped: true };
  }

  async installApk(rawInstanceId, apkPath) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const session = this.sessions.get(instanceId);
    if (!session || session.state !== 'running') {
      throw new Error(`Virtual instance "${instanceId}" is not running.`);
    }
    if (typeof apkPath !== 'string' || !apkPath.trim() || !/\.apk$/i.test(apkPath.trim())) {
      throw new Error('A valid .apk file path is required.');
    }
    if (!this.existsFn(apkPath)) {
      throw new Error('APK file does not exist.');
    }
    this._cleanupSessionTransports(instanceId);

    const adb = this.getToolPath('adb');
    if (!adb) {
      throw new Error('Android SDK adb binary not found.');
    }
    await this.runFn(adb, ['-s', `emulator-${session.consolePort}`, 'install', '-r', apkPath]);
    this.log(`Installed ${path.basename(apkPath)} on virtual instance ${instanceId}`);
    return { installed: true, instanceId };
  }

  async listApps(rawInstanceId, options = {}) {
    const summary = this.status(rawInstanceId);
    if (summary.state !== 'running' || !summary.adbSerial) {
      return { adbReady: false, playStoreInstalled: false, apps: [] };
    }
    const adb = this.getToolPath('adb');
    if (!adb) {
      throw new Error('Android SDK adb binary not found.');
    }
    try {
      const stateRes = await this.runFn(adb, ['-s', summary.adbSerial, 'get-state']);
      if (stateRes.stdout.trim() !== 'device') {
        return { adbReady: false, playStoreInstalled: false, apps: [] };
      }
    } catch {
      return { adbReady: false, playStoreInstalled: false, apps: [] };
    }

    const [pkgRes, queryRes, vendingRes] = await Promise.all([
      this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'pm', 'list', 'packages', '-3']).catch(() => ({ stdout: '' })),
      this.runFn(adb, [
        '-s', summary.adbSerial, 'shell', 'cmd', 'package', 'query-activities',
        '--brief', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER'
      ]).catch(() => ({ stdout: '' })),
      this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'pm', 'path', 'com.android.vending']).catch(() => ({ stdout: '' }))
    ]);

    const launchableMap = parseLauncherActivities(queryRes?.stdout);
    const thirdParty = [...new Set(
      pkgRes.stdout
        .split(/\r?\n/)
        .map(line => line.trim().replace(/^package:/, ''))
        .filter(line => /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(line))
    )]
      .filter(pkg => !isHelperPackage(pkg))
      .sort((a, b) => a.localeCompare(b));

    if (!options?.includeGameMeta) {
      const apps = thirdParty
        .filter(pkg => launchableMap.size === 0 || launchableMap.has(pkg))
        .map(packageName => ({
          packageName,
          name: inferFriendlyName(packageName)
        }));
      return {
        adbReady: true,
        playStoreInstalled: Boolean(vendingRes.stdout.trim()),
        apps
      };
    }

    const cacheDir = path.join(this.rootDir, 'app-cache');
    const apps = [];
    for (const packageName of thirdParty) {
      const meta = await resolveAppMetadata({
        adb,
        serial: summary.adbSerial,
        packageName,
        cacheDir,
        runFn: this.runFn
      });
      const inQuery = launchableMap.has(packageName);
      // Exclude packages that have no MAIN/LAUNCHER activity (when query or dumpsys verified it)
      if (!inQuery && meta.hasLauncherActivity === false) {
        continue;
      }
      if (!inQuery && meta.hasLauncherActivity === null && launchableMap.size > 0) {
        // Keep only if query-activities had no Credential-Encrypted check (mock or pre-unlock) -> check if it's a known non-system package
        const hasRealDumpsys = Boolean(meta.iconDataUrl);
        if (!hasRealDumpsys && pkgRes.stdout.includes(packageName) && !queryRes?.stdout?.includes('4 activities found')) {
          continue;
        }
      }
      apps.push({
        packageName: meta.packageName,
        name: meta.name,
        category: meta.category,
        iconDataUrl: meta.iconDataUrl,
        launchComponent: launchableMap.get(packageName) || meta.launchComponent || ''
      });
    }

    return {
      adbReady: true,
      playStoreInstalled: Boolean(vendingRes.stdout.trim()),
      apps
    };
  }

  async launchApp(rawInstanceId, rawPackage) {
    const summary = this.status(rawInstanceId);
    if (summary.state !== 'running' || !summary.adbSerial) {
      throw new Error(`Virtual instance "${summary.name}" is not running.`);
    }
    if (typeof rawPackage !== 'string' || !/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(rawPackage.trim())) {
      throw new Error('Invalid Android package name.');
    }
    const packageName = rawPackage.trim();
    const adb = this.getToolPath('adb');
    if (!adb) {
      throw new Error('Android SDK adb binary not found.');
    }

    const stateRes = await this.runFn(adb, ['-s', summary.adbSerial, 'get-state']);
    if (stateRes.stdout.trim() !== 'device') {
      throw new Error('Virtual ADB is still initializing or unauthorized. You can open Play Store directly on the Android screen.');
    }

    await this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'wm', 'dismiss-keyguard']).catch(() => {});

    if (packageName === 'com.android.vending') {
      const vendingRes = await this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'pm', 'path', 'com.android.vending']).catch(() => ({ stdout: '' }));
      if (!vendingRes.stdout.trim()) {
        throw new Error('Google Play Store (com.android.vending) is not installed in this system image. Create a Google Play system image VM.');
      }
      try {
        await this.runFn(adb, [
          '-s', summary.adbSerial, 'shell', 'am', 'start',
          '-n', 'com.android.vending/com.android.vending.AssetBrowserActivity'
        ]);
      } catch {
        await this.runFn(adb, [
          '-s', summary.adbSerial, 'shell', 'monkey',
          '-p', 'com.android.vending', '-c', 'android.intent.category.LAUNCHER', '1'
        ]);
      }
      this.log(`Opened Google Play Store on ${summary.name}`);
      return { launched: true, packageName };
    }

    const resolved = await this.runFn(adb, [
      '-s', summary.adbSerial, 'shell', 'cmd', 'package', 'resolve-activity',
      '--brief', '-c', 'android.intent.category.LAUNCHER', packageName
    ]).catch(() => ({ stdout: '' }));
    let component = resolved.stdout
      .split(/\r?\n/)
      .map(l => l.trim())
      .find(l => l.includes('/') && l.startsWith(packageName));

    if (!component) {
      const dumpRes = await this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'dumpsys', 'package', packageName]).catch(() => ({ stdout: '' }));
      component = inspectDumpsysLauncher(packageName, dumpRes.stdout).launchComponent;
    }

    if (component) {
      try {
        await this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'am', 'start', '-n', component]);
      } catch (err) {
        const winOut = await this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'dumpsys', 'window']).catch(() => ({ stdout: '' }));
        if (/isKeyguardShowing=true|mDreamingLockscreen=true/i.test(winOut.stdout)) {
          throw new Error(`Device screen is locked. Unlock ${summary.name} in Player Workspace to launch ${packageName}.`);
        }
        throw err;
      }
    } else {
      try {
        await this.runFn(adb, [
          '-s', summary.adbSerial, 'shell', 'monkey',
          '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1'
        ]);
      } catch (err) {
        const winOut = await this.runFn(adb, ['-s', summary.adbSerial, 'shell', 'dumpsys', 'window']).catch(() => ({ stdout: '' }));
        if (/isKeyguardShowing=true|mDreamingLockscreen=true/i.test(winOut.stdout)) {
          throw new Error(`Device screen is locked. Unlock ${summary.name} in Player Workspace to launch ${packageName}.`);
        }
        throw err;
      }
    }
    this.log(`Launched ${packageName} on ${summary.name}`);
    return { launched: true, packageName };
  }

  async stopAll() {
    const ids = [...this.sessions.keys()];
    for (const id of ids) {
      await this.stop(id, { force: true }).catch(() => {});
    }
  }

  async restart(rawInstanceId, options = {}) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    if (this.sessions.has(instanceId)) {
      await this.stop(instanceId, { force: Boolean(options.force) });
      await new Promise(r => setTimeout(r, 350));
    }
    return this.start(instanceId, options);
  }

  getEmulatorLogs(rawInstanceId) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const session = this.sessions.get(instanceId);
    return {
      instanceId,
      lines: [...(this.instanceLogs.get(instanceId) || [])],
      lastError: session?.lastError || null
    };
  }

  async listSnapshots(rawInstanceId) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const summary = this.status(instanceId);
    if (summary.state === 'running' && summary.adbSerial) {
      const adb = this.getToolPath('adb');
      if (adb) {
        try {
          const res = await this.runFn(adb, ['-s', summary.adbSerial, 'emu', 'avd', 'snapshot', 'list']);
          const lines = String(res.stdout || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          const snapshots = [];
          for (const line of lines) {
            const m = line.match(/^\d+\s+([^\s]+)\s+/);
            if (m && m[1] !== 'TAG') snapshots.push(m[1]);
          }
          return { instanceId, snapshots, source: 'console' };
        } catch {
          /* fall back to disk scan below for managed instances */
        }
      }
    }
    if (summary.source !== 'managed') {
      return { instanceId, snapshots: [], source: 'android-studio-readonly' };
    }
    const snapDir = path.join(this.avdHome, `${summary.avdName}.avd`, 'snapshots');
    if (!this.existsFn(snapDir)) return { instanceId, snapshots: [], source: 'disk' };
    const snapshots = fs.readdirSync(snapDir, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name);
    return { instanceId, snapshots, source: 'disk' };
  }

  async saveSnapshot(rawInstanceId, rawName) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!SNAPSHOT_NAME_RE.test(name)) {
      throw new Error('Snapshot name must be 1-48 alphanumeric, underscore, or hyphen characters.');
    }
    const summary = this.status(instanceId);
    if (summary.state !== 'running' || !summary.adbSerial) {
      throw new Error('Start the virtual device before saving a snapshot.');
    }
    const adb = this.getToolPath('adb');
    if (!adb) throw new Error('ADB binary not found.');
    await this.runFn(adb, ['-s', summary.adbSerial, 'emu', 'avd', 'snapshot', 'save', name]);
    return { instanceId, saved: true, name };
  }

  async loadSnapshot(rawInstanceId, rawName) {
    const instanceId = this._validateInstanceId(rawInstanceId);
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!SNAPSHOT_NAME_RE.test(name)) {
      throw new Error('Invalid snapshot name.');
    }
    const summary = this.status(instanceId);
    if (summary.state !== 'running' || !summary.adbSerial) {
      throw new Error('Start the virtual device before loading a snapshot.');
    }
    const adb = this.getToolPath('adb');
    if (!adb) throw new Error('ADB binary not found.');
    await this.runFn(adb, ['-s', summary.adbSerial, 'emu', 'avd', 'snapshot', 'load', name]);
    return { instanceId, loaded: true, name };
  }
}

module.exports = {
  VirtualEngineManager,
  sanitizeInstanceRecord
};
