const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const DEFAULT_SCRCPY_VERSION = '3.1';
const scrcpyVersionCache = new Map();

function detectScrcpyServerVersion(serverJar, findScrcpyExe) {
  const cacheKey = serverJar || 'default';
  if (scrcpyVersionCache.has(cacheKey)) {
    return scrcpyVersionCache.get(cacheKey);
  }

  const exeName = process.platform === 'win32' ? 'scrcpy.exe' : 'scrcpy';
  const candidates = [];
  if (serverJar) {
    candidates.push(path.join(path.dirname(serverJar), exeName));
  }
  if (typeof findScrcpyExe === 'function') {
    try {
      const found = findScrcpyExe();
      if (found) candidates.push(found);
    } catch {
      // ignore fallback probe failure
    }
  }

  let detected = DEFAULT_SCRCPY_VERSION;
  for (const exe of candidates) {
    if (!exe || !fs.existsSync(exe)) continue;
    try {
      const out = execFileSync(exe, ['--version'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 3000
      });
      const match = String(out).match(/scrcpy\s+([^\s\r\n]+)/i);
      if (match && match[1]) {
        detected = match[1].trim();
        break;
      }
    } catch {
      // try next candidate
    }
  }

  scrcpyVersionCache.set(cacheKey, detected);
  return detected;
}

const PTS_MASK = (1n << 62n) - 1n;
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

    const naluByte = buf[i + headerLen];
    const naluType = naluByte & 0x1f;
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

function findScrcpyServer(findScrcpyExe) {
  const candidates = [];

  try {
    const exe = findScrcpyExe();
    const realExe = fs.realpathSync(exe);
    candidates.push(path.join(path.dirname(realExe), 'scrcpy-server'));
    candidates.push(path.join(path.dirname(exe), 'scrcpy-server'));
  } catch {
    /* ignore if scrcpy.exe not on PATH */
  }

  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'tools', 'scrcpy', 'scrcpy-server'));
  }
  candidates.push(path.join(__dirname, '..', 'resources', 'scrcpy', 'scrcpy-server'));

  if (process.env.LOCALAPPDATA) {
    const wingetPkgDir = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(wingetPkgDir)) {
      try {
        for (const pkg of fs.readdirSync(wingetPkgDir, { withFileTypes: true })) {
          if (!pkg.isDirectory() || !pkg.name.startsWith('Genymobile.scrcpy')) continue;
          const pkgPath = path.join(wingetPkgDir, pkg.name);
          candidates.push(path.join(pkgPath, 'scrcpy-server'));
          for (const sub of fs.readdirSync(pkgPath, { withFileTypes: true })) {
            if (sub.isDirectory()) {
              candidates.push(path.join(pkgPath, sub.name, 'scrcpy-server'));
            }
          }
        }
      } catch {
        /* ignore */
      }
    }
  }

  if (process.env.ProgramFiles) {
    candidates.push(path.join(process.env.ProgramFiles, 'scrcpy', 'scrcpy-server'));
  }

  const found = candidates.find(candidate => {
    try {
      return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  });

  if (!found) {
    throw new Error('Built-in scrcpy-server binary was not found. Use Android SDK Center -> Repair SDK to restore it cleanly.');
  }

  return found;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function connectVideoWithDummy(port, attempts = 40, delayMs = 80) {
  return new Promise((resolve, reject) => {
    let remaining = attempts;
    const tryConnect = () => {
      const sock = net.createConnection({ host: '127.0.0.1', port });
      sock.setNoDelay(true);
      let gotDummy = false;

      const retryOrFail = reason => {
        sock.destroy();
        if (--remaining <= 0) {
          reject(new Error(`Could not connect to scrcpy video socket: ${reason}`));
          return;
        }
        setTimeout(tryConnect, delayMs);
      };

      const onData = chunk => {
        if (!chunk || !chunk.length) return;
        gotDummy = true;
        sock.removeListener('data', onData);
        sock.removeListener('error', onError);
        sock.removeListener('close', onClose);
        const leftover = chunk.length > 1 ? Buffer.from(chunk.subarray(1)) : null;
        resolve({ socket: sock, leftover });
      };

      const onError = err => retryOrFail(err.message);
      const onClose = () => {
        if (!gotDummy) retryOrFail('closed before dummy byte');
      };

      sock.on('data', onData);
      sock.once('error', onError);
      sock.once('close', onClose);
    };
    tryConnect();
  });
}

function connectWithRetry(port, attempts = 25, delayMs = 60) {
  return new Promise((resolve, reject) => {
    let remaining = attempts;
    const tryConnect = () => {
      const sock = net.createConnection({ host: '127.0.0.1', port });
      sock.setNoDelay(true);
      const onError = err => {
        sock.destroy();
        if (--remaining <= 0) {
          reject(new Error(`Could not connect to scrcpy stream socket: ${err.message}`));
          return;
        }
        setTimeout(tryConnect, delayMs);
      };
      sock.once('error', onError);
      sock.once('connect', () => {
        sock.removeListener('error', onError);
        resolve(sock);
      });
    };
    tryConnect();
  });
}

/**
 * Parses scrcpy's 12-byte frame-meta packets from a buffered stream.
 * Header: [uint64_be pts_and_flags][uint32_be packet_size][payload]
 */
class ScrcpyPacketParser {
  constructor(onPacket) {
    this.onPacket = onPacket;
    this.chunks = [];
    this.totalBytes = 0;
  }

  push(chunk) {
    if (!chunk || !chunk.length) return;
    this.chunks.push(chunk);
    this.totalBytes += chunk.length;
    if (this.totalBytes < 12) return;

    const buf = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks, this.totalBytes);
    let offset = 0;

    while (buf.length - offset >= 12) {
      const ptsAndFlags = buf.readBigUInt64BE(offset);
      const size = buf.readUInt32BE(offset + 8);
      if (size > 16 * 1024 * 1024) {
        this.chunks = [];
        this.totalBytes = 0;
        throw new Error(`Invalid scrcpy packet size: ${size}`);
      }
      if (buf.length - offset < 12 + size) break;

      const payloadStart = offset + 12;
      const payload = Buffer.from(buf.subarray(payloadStart, payloadStart + size));
      offset = payloadStart + size;

      const info = inspectAnnexB(payload);
      const rawPtsBig = ptsAndFlags & PTS_MASK;
      const ptsUs = rawPtsBig <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(rawPtsBig) : 0;

      this.onPacket({
        isConfig: info.isConfig && !info.isKeyFrame,
        isKeyFrame: info.isKeyFrame,
        codec: info.codec || null,
        ptsUs,
        data: payload
      });
    }

    const remaining = buf.length - offset;
    this.chunks = remaining > 0 ? [Buffer.from(buf.subarray(offset))] : [];
    this.totalBytes = remaining;
  }
}

/**
 * Parses scrcpy's 12-byte audio-meta packets (raw PCM 16-bit LE 48kHz stereo).
 */
class ScrcpyAudioParser {
  constructor(onPacket) {
    this.onPacket = onPacket;
    this.chunks = [];
    this.totalBytes = 0;
  }

  push(chunk) {
    if (!chunk || !chunk.length) return;
    this.chunks.push(chunk);
    this.totalBytes += chunk.length;
    if (this.totalBytes < 12) return;

    const buf = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks, this.totalBytes);
    let offset = 0;

    while (buf.length - offset >= 12) {
      const ptsAndFlags = buf.readBigUInt64BE(offset);
      const size = buf.readUInt32BE(offset + 8);
      if (size > 4 * 1024 * 1024) {
        this.chunks = [];
        this.totalBytes = 0;
        throw new Error(`Invalid scrcpy audio packet size: ${size}`);
      }
      if (buf.length - offset < 12 + size) break;

      const payloadStart = offset + 12;
      const payload = Buffer.from(buf.subarray(payloadStart, payloadStart + size));
      offset = payloadStart + size;

      const isConfig = (ptsAndFlags & PACKET_FLAG_CONFIG) !== 0n;
      if (isConfig || payload.length === 0) continue;

      const ptsUs = Number(ptsAndFlags & PTS_MASK);
      this.onPacket({ ptsUs, data: payload });
    }

    const remaining = buf.length - offset;
    this.chunks = remaining > 0 ? [Buffer.from(buf.subarray(offset))] : [];
    this.totalBytes = remaining;
  }
}

function buildTouchMessage(action, pointerId, x, y, screenWidth, screenHeight) {
  const buf = Buffer.allocUnsafe(32);
  buf.writeUInt8(2, 0); // TYPE_INJECT_TOUCH_EVENT
  buf.writeUInt8(action, 1); // 0=DOWN, 1=UP, 2=MOVE
  buf.writeBigInt64BE(BigInt(pointerId), 2);
  buf.writeInt32BE(Math.round(x), 10);
  buf.writeInt32BE(Math.round(y), 14);
  buf.writeUInt16BE(Math.max(1, Math.min(65535, Math.round(screenWidth))), 18);
  buf.writeUInt16BE(Math.max(1, Math.min(65535, Math.round(screenHeight))), 20);
  buf.writeUInt16BE(action === 1 ? 0 : 0xffff, 22); // pressure 1.0 or 0
  buf.writeInt32BE(action === 2 ? 0 : 1, 24); // actionButton
  buf.writeInt32BE(action === 1 ? 0 : 1, 28); // buttons
  return buf;
}

function buildKeycodeMessage(action, keycode, repeat = 0, metaState = 0) {
  const buf = Buffer.allocUnsafe(14);
  buf.writeUInt8(0, 0); // TYPE_INJECT_KEYCODE
  buf.writeUInt8(action, 1); // 0=DOWN, 1=UP
  buf.writeInt32BE(keycode | 0, 2);
  buf.writeInt32BE(repeat | 0, 6);
  buf.writeInt32BE(metaState | 0, 10);
  return buf;
}

function buildTextMessage(text) {
  const utf8 = Buffer.from(String(text || ''), 'utf8');
  const buf = Buffer.allocUnsafe(5 + utf8.length);
  buf.writeUInt8(1, 0); // TYPE_INJECT_TEXT
  buf.writeUInt32BE(utf8.length, 1);
  utf8.copy(buf, 5);
  return buf;
}

function toFixedI16Scroll(delta) {
  // scrcpy expects normalized [-1.0, 1.0] which server multiplies by 16.0f.
  const norm = Math.max(-1, Math.min(1, delta));
  return Math.max(-32768, Math.min(32767, Math.round(norm * 32767)));
}

function buildScrollMessage(x, y, screenWidth, screenHeight, hScroll, vScroll, buttons = 0) {
  const buf = Buffer.allocUnsafe(21);
  buf.writeUInt8(3, 0); // TYPE_INJECT_SCROLL_EVENT
  buf.writeInt32BE(Math.round(x), 1);
  buf.writeInt32BE(Math.round(y), 5);
  buf.writeUInt16BE(Math.max(1, Math.min(65535, Math.round(screenWidth))), 9);
  buf.writeUInt16BE(Math.max(1, Math.min(65535, Math.round(screenHeight))), 11);
  buf.writeInt16BE(toFixedI16Scroll(hScroll), 13);
  buf.writeInt16BE(toFixedI16Scroll(vScroll), 15);
  buf.writeInt32BE(buttons | 0, 17);
  return buf;
}

function buildBackOrScreenOnMessage(action) {
  const buf = Buffer.allocUnsafe(2);
  buf.writeUInt8(4, 0); // TYPE_BACK_OR_SCREEN_ON
  buf.writeUInt8(action, 1); // 0=DOWN, 1=UP
  return buf;
}

function parseWindowOrientation(output = '') {
  const rotMatch = String(output).match(/mCurrentRotation=ROTATION_(0|90|180|270)/);
  if (!rotMatch) return null;
  const degrees = Number(rotMatch[1]);
  return {
    degrees,
    isLandscape: degrees === 90 || degrees === 270
  };
}

class ScrcpyStreamManager {
  constructor(getAdbPath, findScrcpyExe, runAdb, log = () => {}) {
    this.getAdbPath = getAdbPath;
    this.findScrcpyExe = findScrcpyExe;
    this.runAdb = runAdb;
    this.log = log;
    this.sessions = new Map();
  }

  hasSession(serial) {
    const s = this.sessions.get(serial);
    return Boolean(s && s.active);
  }

  async start(serial, options = {}, onPacket, onClose, onAudioPacket) {
    await this.stop(serial);

    const adb = this.getAdbPath();
    const serverJar = findScrcpyServer(this.findScrcpyExe);
    const serverVersion = detectScrcpyServerVersion(serverJar, this.findScrcpyExe);
    const remoteJar = '/data/local/tmp/desk-scrcpy-server.jar';
    const scid = crypto.randomInt(0x10000000, 0x7fffffff).toString(16).padStart(8, '0');
    const port = await getFreePort();

    const maxFps = Math.max(30, Math.min(240, Number(options.maxFps) || 120));
    const maxSize = Number.isInteger(options.maxSize) && options.maxSize >= 0 ? options.maxSize : 1280;
    const bitRate = Math.max(2_000_000, Math.min(32_000_000, Number(options.bitRate) || 16_000_000));
    const audioEnabled = options.audio !== false;

    // Read screen dimensions for accurate scrcpy control coordinate injection.
    const sizeOut = await this.runAdb(adb, ['-s', serial, 'shell', 'wm', 'size']).catch(() => ({ stdout: '' }));
    const sizeMatch = sizeOut.stdout.match(/Override size:\s*(\d+)x(\d+)/i) || sizeOut.stdout.match(/Physical size:\s*(\d+)x(\d+)/i);
    const screenWidth = sizeMatch ? Number(sizeMatch[1]) : 1080;
    const screenHeight = sizeMatch ? Number(sizeMatch[2]) : 2400;

    await this.runAdb(adb, ['-s', serial, 'push', serverJar, remoteJar]);
    await this.runAdb(adb, ['-s', serial, 'forward', `tcp:${port}`, `localabstract:scrcpy_${scid}`]);

    const serverArgs = [
      '-s', serial, 'shell',
      `CLASSPATH=${remoteJar}`,
      'app_process', '/', 'com.genymobile.scrcpy.Server', serverVersion,
      `scid=${scid}`,
      'tunnel_forward=true',
      `audio=${audioEnabled ? 'true' : 'false'}`,
      ...(audioEnabled ? ['audio_codec=raw', 'audio_source=output'] : []),
      'video=true',
      'control=true',
      'video_codec=h264',
      `max_fps=${maxFps}`,
      `max_size=${maxSize}`,
      'video_bit_rate=' + bitRate,
      'send_dummy_byte=true',
      'send_device_meta=false',
      'send_codec_meta=false',
      'send_frame_meta=true',
      'cleanup=true'
    ];

    const proc = spawn(adb, serverArgs, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderrLog = '';
    proc.stderr.on('data', chunk => { stderrLog = (stderrLog + chunk.toString()).slice(-800); });
    proc.stdout.on('data', chunk => { stderrLog = (stderrLog + chunk.toString()).slice(-800); });

    const session = {
      serial,
      port,
      scid,
      proc,
      videoSocket: null,
      audioSocket: null,
      controlSocket: null,
      orientationTimer: null,
      lastIsLandscape: null,
      screenWidth,
      screenHeight,
      active: true
    };
    this.sessions.set(serial, session);

    try {
      const { socket: videoSocket, leftover } = await connectVideoWithDummy(port, 45, 80);
      const audioSocket = audioEnabled ? await connectWithRetry(port, 20, 60).catch(() => null) : null;
      const controlSocket = await connectWithRetry(port, 20, 60);
      if (!session.active) {
        videoSocket.destroy();
        audioSocket?.destroy();
        controlSocket.destroy();
        return session;
      }

      session.videoSocket = videoSocket;
      session.audioSocket = audioSocket;
      session.controlSocket = controlSocket;

      const parser = new ScrcpyPacketParser(pkt => {
        if (session.active) onPacket(pkt);
      });

      if (leftover && leftover.length) {
        parser.push(leftover);
      }

      videoSocket.on('data', chunk => {
        try {
          parser.push(chunk);
        } catch (err) {
          this.log(`Stream parser error for ${serial}: ${err.message}`, 'warning');
          this.stop(serial);
        }
      });

      if (audioSocket && typeof onAudioPacket === 'function') {
        const audioParser = new ScrcpyAudioParser(pkt => {
          if (session.active) onAudioPacket(pkt);
        });
        audioSocket.on('data', chunk => {
          try {
            audioParser.push(chunk);
          } catch {
            audioSocket.destroy();
          }
        });
        audioSocket.on('error', () => {});
      }

      const cleanup = reason => {
        if (!session.active) return;
        this.stop(serial).catch(() => {});
        onClose?.(reason);
      };

      videoSocket.on('close', () => cleanup('video-closed'));
      videoSocket.on('error', err => cleanup(err.message));
      controlSocket.on('error', () => {});
      proc.on('exit', () => cleanup('server-exited'));

      // Sync scrcpy-server video encoder when Android rotates between portrait and landscape
      // (Android 16 devices may not re-emit SPS/PPS until TYPE_RESET_VIDEO is sent).
      let checkingOrientation = false;
      session.orientationTimer = setInterval(async () => {
        if (!session.active || checkingOrientation) return;
        checkingOrientation = true;
        try {
          const res = await this.runAdb(adb, ['-s', serial, 'shell', 'dumpsys', 'window', 'displays']);
          if (!session.active) return;
          const ori = parseWindowOrientation(res?.stdout);
          if (!ori) return;
          if (session.lastIsLandscape === null) {
            session.lastIsLandscape = ori.isLandscape;
          } else if (ori.isLandscape !== session.lastIsLandscape) {
            session.lastIsLandscape = ori.isLandscape;
            this.resetVideo(serial);
          }
        } catch {
          /* ignore transient adb poll errors */
        } finally {
          checkingOrientation = false;
        }
      }, 900);
      session.orientationTimer.unref?.();

      this.log(`Started ${maxFps} FPS H.264 stream for ${serial} (${maxSize || 'native'}p)`);
      return { started: true, maxFps, screenWidth, screenHeight };
    } catch (err) {
      await this.stop(serial);
      throw new Error(`${err.message}${stderrLog ? ` (${stderrLog.trim()})` : ''}`);
    }
  }

  injectTouch(serial, action, pointerId, x, y, videoWidth, videoHeight) {
    const session = this.sessions.get(serial);
    if (!session?.active || !session.controlSocket?.writable) return false;
    const w = videoWidth || session.videoWidth || session.screenWidth;
    const h = videoHeight || session.videoHeight || session.screenHeight;
    if (videoWidth && videoHeight) {
      session.videoWidth = videoWidth;
      session.videoHeight = videoHeight;
    }
    const msg = buildTouchMessage(action, pointerId, x, y, w, h);
    session.controlSocket.write(msg);
    return true;
  }

  injectScroll(serial, x, y, videoWidth, videoHeight, hScroll, vScroll) {
    const session = this.sessions.get(serial);
    if (!session?.active || !session.controlSocket?.writable) return false;
    const w = videoWidth || session.videoWidth || session.screenWidth;
    const h = videoHeight || session.videoHeight || session.screenHeight;
    if (videoWidth && videoHeight) {
      session.videoWidth = videoWidth;
      session.videoHeight = videoHeight;
    }
    const msg = buildScrollMessage(x, y, w, h, hScroll, vScroll, 0);
    session.controlSocket.write(msg);
    return true;
  }

  injectKeycode(serial, action, keycode, repeat = 0, metaState = 0) {
    const session = this.sessions.get(serial);
    if (!session?.active || !session.controlSocket?.writable) return false;
    session.controlSocket.write(buildKeycodeMessage(action, keycode, repeat, metaState));
    return true;
  }

  injectText(serial, text) {
    const session = this.sessions.get(serial);
    if (!session?.active || !session.controlSocket?.writable) return false;
    session.controlSocket.write(buildTextMessage(text));
    return true;
  }

  injectBackOrScreenOn(serial) {
    const session = this.sessions.get(serial);
    if (!session?.active || !session.controlSocket?.writable) return false;
    session.controlSocket.write(buildBackOrScreenOnMessage(0));
    session.controlSocket.write(buildBackOrScreenOnMessage(1));
    return true;
  }

  resetVideo(serial) {
    const session = this.sessions.get(serial);
    if (!session?.active || !session.controlSocket?.writable) return false;
    session.controlSocket.write(Buffer.from([17])); // TYPE_RESET_VIDEO
    return true;
  }

  async stop(serial) {
    const session = this.sessions.get(serial);
    if (!session) return false;
    session.active = false;
    this.sessions.delete(serial);
    if (session.orientationTimer) {
      clearInterval(session.orientationTimer);
      session.orientationTimer = null;
    }

    try { session.videoSocket?.destroy(); } catch { /* ignore */ }
    try { session.audioSocket?.destroy(); } catch { /* ignore */ }
    try { session.controlSocket?.destroy(); } catch { /* ignore */ }
    try {
      if (session.proc && session.proc.exitCode === null && !session.proc.killed) {
        session.proc.kill();
      }
    } catch { /* ignore */ }

    const adb = this.getAdbPath();
    await this.runAdb(adb, ['-s', serial, 'forward', '--remove', `tcp:${session.port}`]).catch(() => {});
    return true;
  }

  async stopAll() {
    for (const serial of [...this.sessions.keys()]) {
      await this.stop(serial);
    }
  }
}

function buildScrcpyLaunchArgs(serial, options = {}) {
  const maxFps = Math.max(30, Math.min(240, Number(options?.maxFps) || 144));
  const rawBitrate = typeof options?.videoBitRate === 'string' ? options.videoBitRate.trim() : '';
  const videoBitRate = /^\d{1,3}[MK]$/i.test(rawBitrate) ? rawBitrate.toUpperCase() : '16M';
  const maxSize = Number(options?.maxSize) || 0;
  const args = [
    '-s', serial,
    '--max-fps', String(maxFps),
    '--video-bit-rate', videoBitRate
  ];
  if (maxSize >= 480 && maxSize <= 2560) {
    args.push('--max-size', String(Math.round(maxSize)));
  }
  if (!options?.audio) {
    args.push('--no-audio');
  }
  if (options?.fullscreen) {
    args.push('--fullscreen');
  }
  args.push('--window-title', `EmuDesk - ${serial} (${maxFps} FPS)`);
  return args;
}

module.exports = {
  ScrcpyPacketParser,
  ScrcpyAudioParser,
  ScrcpyStreamManager,
  findScrcpyServer,
  detectScrcpyServerVersion,
  parseWindowOrientation,
  buildScrcpyLaunchArgs,
  buildTouchMessage,
  buildKeycodeMessage,
  buildTextMessage,
  buildScrollMessage,
  buildBackOrScreenOnMessage
};
