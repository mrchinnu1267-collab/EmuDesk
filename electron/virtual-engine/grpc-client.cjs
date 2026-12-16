const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');

const PROTO_PATH = path.join(__dirname, 'proto', 'emulator_controller.proto');

let cachedPackageDef = null;
function loadEmulatorControllerService() {
  if (!cachedPackageDef) {
    const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
      keepCase: true,
      longs: Number,
      enums: String,
      defaults: true,
      oneofs: true
    });
    const loaded = grpc.loadPackageDefinition(packageDefinition);
    cachedPackageDef = loaded.android.emulation.control.EmulatorController;
  }
  return cachedPackageDef;
}

function parseIniKeyValues(content) {
  const result = {};
  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    result[key] = value;
  }
  return result;
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/**
 * Discovers the local gRPC port and authentication token from the emulator's
 * pid_<pid>.ini discovery file. Keeps credentials strictly in Electron Main.
 */
function discoverGrpcCredentials({
  pid,
  avdName,
  grpcPort,
  consolePort,
  avdHome,
  env = process.env,
  existsFn = fs.existsSync,
  readFileFn = fs.readFileSync,
  readdirFn = fs.readdirSync,
  isPidAliveFn = isPidAlive
} = {}) {
  const tempRoot = env.TEMP || env.TMP || os.tmpdir();
  const localAppData = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');

  const dirs = [
    avdHome ? path.join(avdHome, 'running') : null,
    path.join(tempRoot, 'AndroidEmulator'),
    path.join(tempRoot, 'avd', 'running'),
    path.join(localAppData, 'Temp', 'avd', 'running')
  ].filter(Boolean);

  const parseDiscovery = filePath => {
    const parsed = parseIniKeyValues(readFileFn(filePath, 'utf8'));
    const port = Number(parsed['grpc.port'] || parsed.port);
    const token = parsed['grpc.token'] || parsed.token || '';
    const base = path.basename(filePath);
    const pidMatch = base.match(/^pid_(\d+)\.ini$/);
    const qemuPid = pidMatch ? Number(pidMatch[1]) : null;
    if (Number.isInteger(port) && port > 0 && port <= 65535) {
      return { port, token, qemuPid, parsed, discoveryFile: filePath };
    }
    return null;
  };

  if (pid) {
    const fileName = `pid_${pid}.ini`;
    for (const dir of dirs) {
      const filePath = path.join(dir, fileName);
      if (!existsFn(filePath)) continue;
      try {
        const res = parseDiscovery(filePath);
        if (res) return { port: res.port, token: res.token, qemuPid: res.qemuPid, discoveryFile: res.discoveryFile };
      } catch {
        /* ignore unreadable discovery candidate */
      }
    }
  }

  // On Windows, emulator.exe spawns qemu-system-x86_64*.exe which writes pid_<qemuPid>.ini.
  // Filter to live PIDs so stale pid_*.ini files from force-killed runs are never reused.
  if (avdName || grpcPort || consolePort) {
    const matches = [];
    for (const dir of dirs) {
      if (!existsFn(dir)) continue;
      let entries = [];
      try {
        entries = readdirFn(dir);
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!/^pid_\d+\.ini$/i.test(entry)) continue;
        const filePath = path.join(dir, entry);
        try {
          const res = parseDiscovery(filePath);
          if (!res) continue;
          const matchesAvd = avdName && (res.parsed['avd.name'] === avdName || res.parsed['avd.id'] === avdName);
          const matchesGrpc = grpcPort && res.port === Number(grpcPort);
          const matchesSerial = consolePort && Number(res.parsed['port.serial']) === Number(consolePort);
          if (matchesAvd || matchesGrpc || matchesSerial) {
            matches.push({ res, alive: res.qemuPid ? isPidAliveFn(res.qemuPid) : true });
          }
        } catch {
          /* ignore unreadable pid_*.ini */
        }
      }
    }
    const chosen = matches.find(m => m.alive) || null;
    if (chosen) {
      const { res } = chosen;
      return { port: res.port, token: res.token, qemuPid: res.qemuPid, discoveryFile: res.discoveryFile };
    }
  }

  return null;
}

class VirtualGrpcClient {
  constructor({ port, token = '', address = '127.0.0.1' } = {}) {
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error('Valid gRPC port is required.');
    }
    this.port = port;
    this.address = address;
    this._token = typeof token === 'string' ? token : '';

    const ServiceCtor = loadEmulatorControllerService();
    this.client = new ServiceCtor(
      `${this.address}:${this.port}`,
      grpc.credentials.createInsecure(),
      {
        'grpc.max_receive_message_length': 64 * 1024 * 1024
      }
    );
    this.closed = false;
  }

  _metadata() {
    const meta = new grpc.Metadata();
    if (this._token) {
      meta.set('authorization', `Bearer ${this._token}`);
    }
    return meta;
  }

  getStatus(timeoutMs = 3000) {
    if (this.closed) return Promise.reject(new Error('gRPC client is closed.'));
    return new Promise((resolve, reject) => {
      const deadline = new Date(Date.now() + timeoutMs);
      this.client.getStatus({}, this._metadata(), { deadline }, (err, res) => {
        if (err) reject(err);
        else resolve(res);
      });
    });
  }

  sendTouch(touches, display = 0) {
    if (this.closed) return Promise.reject(new Error('gRPC client is closed.'));
    return new Promise((resolve, reject) => {
      this.client.sendTouch({ touches, display }, this._metadata(), err => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  sendKey(keyboardEvent) {
    if (this.closed) return Promise.reject(new Error('gRPC client is closed.'));
    return new Promise((resolve, reject) => {
      this.client.sendKey(keyboardEvent, this._metadata(), err => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  streamScreenshot(formatOptions = {}, onFrame, onError) {
    if (this.closed) {
      throw new Error('gRPC client is closed.');
    }
    const call = this.client.streamScreenshot(
      {
        format: formatOptions.format || 'RGBA8888',
        width: formatOptions.width || 0,
        height: formatOptions.height || 0,
        display: formatOptions.display || 0
      },
      this._metadata()
    );

    call.on('data', frame => {
      if (!this.closed && typeof onFrame === 'function') {
        onFrame(frame);
      }
    });
    call.on('error', err => {
      if (!this.closed && err?.code !== grpc.status.CANCELLED && typeof onError === 'function') {
        onError(err);
      }
    });
    call.on('end', () => {
      if (!this.closed && typeof onError === 'function') {
        onError(new Error('gRPC screenshot stream ended.'));
      }
    });

    return {
      cancel: () => {
        try {
          call.cancel();
        } catch {
          /* ignore cancel errors */
        }
      }
    };
  }

  streamAudio(audioFormat = {}, onPacket, onError) {
    if (this.closed) {
      throw new Error('gRPC client is closed.');
    }
    if (typeof this.client.streamAudio !== 'function') {
      throw new Error('gRPC streamAudio RPC is unavailable on loaded EmulatorController service.');
    }
    const call = this.client.streamAudio(
      {
        samplingRate: Number(audioFormat.samplingRate) || 48000,
        channels: audioFormat.channels || 'Stereo',
        format: audioFormat.format || 'AUD_FMT_S16',
        mode: audioFormat.mode || 'MODE_REAL_TIME'
      },
      this._metadata()
    );

    call.on('data', packet => {
      if (!this.closed && typeof onPacket === 'function') {
        onPacket(packet);
      }
    });
    call.on('error', err => {
      if (!this.closed && err?.code !== grpc.status.CANCELLED && typeof onError === 'function') {
        onError(err);
      }
    });
    call.on('end', () => {
      if (!this.closed && typeof onError === 'function') {
        onError(new Error('gRPC audio stream ended.'));
      }
    });

    return {
      cancel: () => {
        try {
          call.cancel();
        } catch {
          /* ignore cancel errors */
        }
      }
    };
  }

  close() {
    this.closed = true;
    this._token = '';
    try {
      this.client.close();
    } catch {
      /* ignore close errors */
    }
  }
}

module.exports = {
  PROTO_PATH,
  loadEmulatorControllerService,
  parseIniKeyValues,
  discoverGrpcCredentials,
  VirtualGrpcClient
};
