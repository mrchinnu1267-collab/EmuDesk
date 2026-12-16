const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const PTS_MASK = (1n << 60n) - 1n;
const PACKET_FLAG_CONFIG = 1n << 63n;

function inspectAnnexB(buf) {
  let isConfig = false;
  let isKeyFrame = false;
  let codec = '';

  for (let i = 0; i <= buf.length - 5; i++) {
    let headerLen = 0;
    if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 0 && buf[i + 3] === 1) {
      headerLen = 4;
    } else if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1) {
      headerLen = 3;
    }
    if (!headerLen) continue;

    const naluType = buf[i + headerLen] & 0x1f;
    if (naluType === 7 || naluType === 8) {
      isConfig = true;
      if (naluType === 7 && i + headerLen + 3 < buf.length && !codec) {
        const p = buf[i + headerLen + 1].toString(16).padStart(2, '0');
        const c = buf[i + headerLen + 2].toString(16).padStart(2, '0');
        const l = buf[i + headerLen + 3].toString(16).padStart(2, '0');
        codec = `avc1.${p}${c}${l}`;
      }
    } else if (naluType === 5) {
      isKeyFrame = true;
    }
    i += headerLen;
  }

  return { isConfig, isKeyFrame, codec };
}

class VirtualH264Parser {
  constructor(onPacket) {
    this.onPacket = onPacket;
    this.buffer = Buffer.alloc(0);
  }

  push(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    while (this.buffer.length >= 12) {
      const headerVal = this.buffer.readBigUInt64BE(0);
      const size = this.buffer.readUInt32BE(8);
      if (size > 16 * 1024 * 1024) {
        throw new Error(`Invalid H.264 packet size: ${size}`);
      }
      if (this.buffer.length < 12 + size) break;

      const payload = Buffer.from(this.buffer.subarray(12, 12 + size));
      this.buffer = this.buffer.subarray(12 + size);

      const isConfigFlag = (headerVal & PACKET_FLAG_CONFIG) !== 0n;
      const ptsUs = Number(headerVal & PTS_MASK);
      const info = inspectAnnexB(payload);

      this.onPacket({
        type: isConfigFlag || info.isConfig ? 'config' : 'frame',
        isKeyFrame: info.isKeyFrame,
        codec: info.codec,
        timestampUs: ptsUs,
        data: payload
      });
    }
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function findBundledScrcpyServer() {
  const candidates = [
    path.join(__dirname, '..', '..', 'resources', 'scrcpy', 'scrcpy-server'),
    process.resourcesPath ? path.join(process.resourcesPath, 'tools', 'scrcpy', 'scrcpy-server') : null
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

function connectWithDummy(port, attempts = 35, delayMs = 90, isAborted = () => false) {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      if (isAborted()) {
        reject(new Error('H.264 server process exited before stream connected.'));
        return;
      }
      tries++;
      const sock = net.createConnection({ host: '127.0.0.1', port });
      let settled = false;

      const retry = err => {
        if (settled) return;
        settled = true;
        sock.removeAllListeners();
        try { sock.destroy(); } catch {}
        if (!isAborted() && tries < attempts) {
          setTimeout(attempt, delayMs);
        } else {
          reject(err || new Error('Timed out waiting for scrcpy-server H.264 stream.'));
        }
      };

      sock.setTimeout(1200, () => retry(new Error('Timed out waiting for scrcpy dummy byte.')));
      sock.once('error', retry);
      sock.once('close', () => retry(new Error('ADB forward socket closed before dummy byte arrived.')));
      sock.on('data', chunk => {
        if (settled) return;
        if (!chunk || chunk.length === 0) return;
        settled = true;
        sock.setTimeout(0);
        sock.removeListener('error', retry);
        sock.removeAllListeners('close');
        sock.removeAllListeners('data');
        resolve({ socket: sock, leftover: chunk.subarray(1) });
      });
    };
    attempt();
  });
}

/**
 * Isolated H.264 stream manager for Virtual Android instances only.
 * Completely independent from physical-device ScrcpyStreamManager.
 */
class VirtualH264StreamManager {
  constructor({ getAdbPath, runFn, emitPacket = () => {}, emitStatus = () => {}, log = () => {} } = {}) {
    this.getAdbPath = getAdbPath;
    this.runFn = runFn;
    this.emitPacket = emitPacket;
    this.emitStatus = emitStatus;
    this.log = log;
    this.sessions = new Map();
    this.pendingOps = new Map();
  }

  _serialize(instanceId, fn) {
    const prev = this.pendingOps.get(instanceId) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.pendingOps.set(instanceId, next.catch(() => {}));
    return next;
  }

  async start(instanceId, adbSerial, options = {}) {
    return this._serialize(instanceId, async () => {
      await this._stopInternal(instanceId);

      const adb = this.getAdbPath?.();
      if (!adb) {
        return { started: false, reason: 'adb_missing', message: 'ADB binary not found.' };
      }
      const serverJar = findBundledScrcpyServer();
      if (!serverJar) {
        return { started: false, reason: 'server_missing', message: 'Bundled scrcpy-server not found.' };
      }

      try {
        const stateOut = await this.runFn(adb, ['-s', adbSerial, 'get-state']);
        if (stateOut.stdout.trim() !== 'device') {
          return { started: false, reason: 'adb_not_ready', message: `ADB state is "${stateOut.stdout.trim()}".` };
        }
      } catch (err) {
        return { started: false, reason: 'adb_unauthorized', message: err?.message || 'Virtual ADB is offline or unauthorized.' };
      }

      const maxFps = Math.max(30, Math.min(165, Number(options.maxFps) || 120));
      const maxSize = Number.isInteger(options.maxSize) && options.maxSize > 0 ? options.maxSize : 0;
      const bitRate = Math.max(2_000_000, Math.min(24_000_000, Number(options.bitRate) || 12_000_000));
      const port = await getFreePort();
      // scrcpy Java Options.parse uses Integer.parseInt(scid, 16), which requires signed 31-bit non-negative hex.
      const scid = crypto.randomInt(1, 0x7fffffff).toString(16).padStart(8, '0');
      const remoteJar = '/data/local/tmp/emudesk-virtual-h264.jar';

      await this.runFn(adb, ['-s', adbSerial, 'push', serverJar, remoteJar]);
      await this.runFn(adb, ['-s', adbSerial, 'forward', `tcp:${port}`, `localabstract:scrcpy_${scid}`]);

      const serverArgs = [
        '-s', adbSerial, 'shell',
        `CLASSPATH=${remoteJar}`,
        'app_process', '/', 'com.genymobile.scrcpy.Server', '3.1',
        `scid=${scid}`,
        'tunnel_forward=true',
        'audio=false',
        'video=true',
        'control=true',
        'video_codec=h264',
        `max_fps=${maxFps}`,
        `max_size=${maxSize}`,
        `video_bit_rate=${bitRate}`,
        'send_dummy_byte=true',
        'send_device_meta=false',
        'send_codec_meta=false',
        'send_frame_meta=true',
        'cleanup=true'
      ];

      const proc = spawn(adb, serverArgs, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const session = {
        instanceId,
        adbSerial,
        port,
        proc,
        socket: null,
        controlSocket: null,
        orientationTimer: null,
        lastIsLandscape: null,
        active: true,
        timestamps: [],
        fps: 0,
        stderrTail: ''
      };
      this.sessions.set(instanceId, session);

      proc.stdout?.on('data', chunk => {
        const text = chunk.toString();
        session.stderrTail = `${session.stderrTail}${text}`.slice(-512);
      });
      proc.stderr?.on('data', chunk => {
        const text = chunk.toString();
        session.stderrTail = `${session.stderrTail}${text}`.slice(-512);
      });
      proc.on('exit', code => {
        if (session.active) {
          const reason = session.stderrTail.trim() || `scrcpy-server exited (code ${code})`;
          this.log(`Virtual H.264 process exited (${instanceId}): ${reason}`, 'warning');
          this.emitStatus({ instanceId, status: 'error', reason });
          this._stopInternal(instanceId).catch(() => {});
        }
      });

      try {
        const { socket, leftover } = await connectWithDummy(port, 40, 80, () => !session.active);
        if (!session.active) {
          socket.destroy();
          return { started: false, reason: 'stopped' };
        }
        session.socket = socket;
        socket.setNoDelay(true);

        // Connect control socket (for TYPE_RESET_VIDEO on Android rotation).
        const ctrlSock = net.createConnection({ host: '127.0.0.1', port });
        ctrlSock.setNoDelay(true);
        ctrlSock.on('error', () => {});
        session.controlSocket = ctrlSock;

        let checkingOri = false;
        session.orientationTimer = setInterval(async () => {
          if (!session.active || checkingOri) return;
          checkingOri = true;
          try {
            const res = await this.runFn(adb, ['-s', adbSerial, 'shell', 'dumpsys', 'window', 'displays']);
            if (!session.active) return;
            const rotMatch = String(res?.stdout || '').match(/mCurrentRotation=ROTATION_(0|90|180|270)/);
            if (!rotMatch) return;
            const deg = Number(rotMatch[1]);
            const isLand = deg === 90 || deg === 270;
            if (session.lastIsLandscape === null) {
              session.lastIsLandscape = isLand;
            } else if (isLand !== session.lastIsLandscape) {
              session.lastIsLandscape = isLand;
              if (session.controlSocket?.writable) {
                session.controlSocket.write(Buffer.from([17])); // TYPE_RESET_VIDEO
              }
            }
          } catch {
            /* ignore transient adb poll */
          } finally {
            checkingOri = false;
          }
        }, 900);
        session.orientationTimer.unref?.();

        const parser = new VirtualH264Parser(pkt => {
          if (!session.active) return;
          const now = Date.now();
          if (pkt.type === 'frame') {
            session.timestamps.push(now);
            while (session.timestamps.length && now - session.timestamps[0] > 1000) {
              session.timestamps.shift();
            }
            session.fps = session.timestamps.length;
          }
          this.emitPacket({
            instanceId,
            type: pkt.type,
            isKeyFrame: pkt.isKeyFrame,
            codec: pkt.codec,
            timestampUs: pkt.timestampUs,
            emittedAtMs: now,
            receivedFps: session.fps,
            data: pkt.data
          });
        });

        if (leftover?.length) parser.push(leftover);
        socket.on('data', chunk => {
          try {
            parser.push(chunk);
          } catch (err) {
            this.log(`Virtual H.264 parser error (${instanceId}): ${err.message}`, 'warning');
            this.emitStatus({ instanceId, status: 'error', reason: err.message });
            this._stopInternal(instanceId).catch(() => {});
          }
        });
        socket.on('error', err => {
          if (session.active) {
            this.emitStatus({ instanceId, status: 'error', reason: err?.message || 'H.264 socket error' });
            this._stopInternal(instanceId).catch(() => {});
          }
        });
        socket.on('close', () => {
          if (session.active) {
            this.emitStatus({ instanceId, status: 'stopped', reason: 'H.264 stream closed' });
            this._stopInternal(instanceId).catch(() => {});
          }
        });

        this.emitStatus({ instanceId, status: 'streaming', maxFps, maxSize, bitRate });
        this.log(`Started virtual H.264 stream for ${instanceId} (maxFps=${maxFps}, maxSize=${maxSize}, bitRate=${bitRate})`);
        return { started: true, instanceId, port, maxFps, maxSize, bitRate };
      } catch (err) {
        const msg = err?.message || session.stderrTail.trim() || 'H.264 stream failed to connect.';
        await this._stopInternal(instanceId);
        return { started: false, reason: 'connect_failed', message: msg };
      }
    });
  }

  async _stopInternal(instanceId) {
    const session = this.sessions.get(instanceId);
    if (!session) return false;
    session.active = false;
    this.sessions.delete(instanceId);
    if (session.orientationTimer) {
      clearInterval(session.orientationTimer);
      session.orientationTimer = null;
    }
    try { session.socket?.destroy(); } catch {}
    try { session.controlSocket?.destroy(); } catch {}
    try {
      if (session.proc && session.proc.exitCode === null && !session.proc.killed) {
        session.proc.kill();
      }
    } catch {}
    const adb = this.getAdbPath?.();
    if (adb && session.adbSerial && session.port) {
      await this.runFn(adb, ['-s', session.adbSerial, 'forward', '--remove', `tcp:${session.port}`]).catch(() => {});
    }
    this.emitStatus({ instanceId, status: 'stopped' });
    return true;
  }

  async stop(instanceId) {
    return this._serialize(instanceId, () => this._stopInternal(instanceId));
  }

  async stopAll() {
    for (const id of [...this.sessions.keys()]) {
      await this.stop(id);
    }
  }
}

module.exports = {
  VirtualH264StreamManager,
  VirtualH264Parser,
  inspectAnnexB
};
