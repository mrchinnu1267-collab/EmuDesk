const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const grpc = require('@grpc/grpc-js');

const {
  loadEmulatorControllerService,
  discoverGrpcCredentials,
  VirtualGrpcClient
} = require('../electron/virtual-engine/grpc-client.cjs');
const { VirtualFrameStreamManager, validateFramePayload } = require('../electron/virtual-engine/frame-stream.cjs');
const { VirtualInputEngine } = require('../electron/virtual-engine/input-adapter.cjs');

function startMockGrpcServer({ expectedToken = 'secret-token-123' } = {}) {
  const ServiceCtor = loadEmulatorControllerService();
  const server = new grpc.Server();
  const recordedTouches = [];
  const recordedKeys = [];
  let failStream = false;

  const checkAuth = call => {
    if (!expectedToken) return true;
    const auth = call.metadata.get('authorization')[0] || '';
    return auth === `Bearer ${expectedToken}`;
  };

  server.addService(ServiceCtor.service, {
    getStatus(call, callback) {
      if (!checkAuth(call)) {
        return callback({ code: grpc.status.UNAUTHENTICATED, message: 'Invalid gRPC token' });
      }
      callback(null, { version: '34.2.15', uptime: 1200, booted: true });
    },
    sendTouch(call, callback) {
      if (!checkAuth(call)) {
        return callback({ code: grpc.status.UNAUTHENTICATED, message: 'Invalid gRPC token' });
      }
      recordedTouches.push(call.request);
      callback(null, {});
    },
    sendKey(call, callback) {
      if (!checkAuth(call)) {
        return callback({ code: grpc.status.UNAUTHENTICATED, message: 'Invalid gRPC token' });
      }
      recordedKeys.push(call.request);
      callback(null, {});
    },
    streamScreenshot(call) {
      if (!checkAuth(call)) {
        call.emit('error', { code: grpc.status.UNAUTHENTICATED, message: 'Invalid gRPC token' });
        return;
      }
      if (failStream) {
        call.destroy(new Error('Simulated stream disconnect'));
        return;
      }
      // Emit 4 valid 2x2 RGBA8888 frames (16 bytes each)
      for (let seq = 1; seq <= 4; seq++) {
        call.write({
          format: { format: 'RGBA8888', width: 2, height: 2, display: 0 },
          width: 2,
          height: 2,
          image: Buffer.alloc(16, seq),
          seq,
          timestampUs: seq * 16000
        });
      }
      call.end();
    }
  });

  return new Promise((resolve, reject) => {
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (err, port) => {
      if (err) return reject(err);
      resolve({
        server,
        port,
        recordedTouches,
        recordedKeys,
        setFailStream: v => { failStream = v; },
        close: () => new Promise(res => server.tryShutdown(() => res()))
      });
    });
  });
}

test('discoverGrpcCredentials parses pid_<pid>.ini without leaking token errors', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-ini-'));
  const runningDir = path.join(tmpDir, 'running');
  fs.mkdirSync(runningDir, { recursive: true });
  fs.writeFileSync(
    path.join(runningDir, 'pid_9876.ini'),
    'grpc.port=8652\ngrpc.token=abc-xyz-token\n',
    'utf8'
  );

  const creds = discoverGrpcCredentials({ pid: 9876, avdHome: tmpDir });
  assert.deepEqual(creds, {
    port: 8652,
    token: 'abc-xyz-token',
    qemuPid: 9876,
    discoveryFile: path.join(runningDir, 'pid_9876.ini')
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('VirtualGrpcClient enforces token authentication and rejects invalid tokens', async () => {
  const srv = await startMockGrpcServer({ expectedToken: 'valid-token' });
  const badClient = new VirtualGrpcClient({ port: srv.port, token: 'wrong-token' });
  const goodClient = new VirtualGrpcClient({ port: srv.port, token: 'valid-token' });

  await assert.rejects(() => badClient.getStatus(), /UNAUTHENTICATED|Invalid gRPC token/i);
  const status = await goodClient.getStatus();
  assert.equal(status.version, '34.2.15');
  assert.equal(status.booted, true);

  badClient.close();
  goodClient.close();
  await srv.close();
});

test('VirtualFrameStreamManager validates frames, enforces bounded queue, and tracks disconnect/reconnect', async () => {
  const srv = await startMockGrpcServer({ expectedToken: 'tok' });
  const client = new VirtualGrpcClient({ port: srv.port, token: 'tok' });

  assert.throws(() => validateFramePayload({ width: 0, height: 10, format: 'RGBA8888', image: Buffer.alloc(4) }), /Invalid frame dimensions/);
  assert.throws(() => validateFramePayload({ width: 10, height: 10, format: 'RGBA8888', image: Buffer.alloc(10) }), /truncated/);

  const errors = [];
  const packets = [];
  const frames = new VirtualFrameStreamManager({
    maxQueueSize: 2,
    emitPacket: p => packets.push(p),
    onError: (_id, err) => errors.push(err)
  });

  frames.start('v1', client, { format: 'RGBA8888' });
  await new Promise(resolve => setTimeout(resolve, 120));

  assert.equal(packets.length, 4);
  const metrics = frames.getMetrics('v1');
  assert.equal(metrics.queueDepth, 1);
  assert.equal(metrics.droppedFrames, 0);
  assert.equal(metrics.fps, 4);

  const latest = frames.consumeLatestFrame('v1');
  assert.equal(latest.seq, 4);
  assert.equal(frames.getMetrics('v1').queueDepth, 0);

  // Reconnect after simulated stream error
  srv.setFailStream(true);
  frames.start('v1', client, { format: 'RGBA8888' });
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.ok(errors.length >= 1);

  srv.setFailStream(false);
  frames.start('v1', client, { format: 'RGBA8888' });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(frames.consumeLatestFrame('v1')?.seq >= 1);

  frames.stopAll();
  client.close();
  await srv.close();
});

test('VirtualInputEngine handles multi-touch, keyboard, text, and releaseAll cleanly', async () => {
  const srv = await startMockGrpcServer({ expectedToken: 'tok' });
  const client = new VirtualGrpcClient({ port: srv.port, token: 'tok' });
  const input = new VirtualInputEngine({ getGrpcClient: () => client });

  // Multi-touch: pointer 1 (joystick) + pointer 5 (fire)
  await input.touchDown('v1', 1, 120, 480);
  await input.touchDown('v1', 5, 800, 600);
  assert.equal(srv.recordedTouches.length, 2);
  assert.equal(srv.recordedTouches[1].touches.length, 2);
  assert.deepEqual(
    srv.recordedTouches[1].touches.map(t => t.identifier).sort(),
    [1, 5]
  );

  await input.touchMove('v1', 1, 160, 460);
  assert.equal(srv.recordedTouches[2].touches.find(t => t.identifier === 1).x, 160);

  // Keyboard & text
  await input.keyEvent('v1', 0, 57, 'Space');
  await input.keyEvent('v1', 1, 57, 'Space');
  await input.keyText('v1', 'hello');
  assert.equal(srv.recordedKeys.length, 3);
  assert.equal(srv.recordedKeys[0].eventType, 'keydown');
  assert.equal(srv.recordedKeys[1].eventType, 'keyup');
  assert.equal(srv.recordedKeys[2].text, 'hello');

  // Validation
  await assert.rejects(() => input.touchDown('v1', 99, 10, 10), /Invalid pointerId/);
  await assert.rejects(() => input.touchDown('v1', 1, -5, 10), /Invalid X/);
  await assert.rejects(() => input.keyText('v1', 'bad\u0000text'), /unsupported control characters/i);

  // releaseAll sends pressure=0 for both held pointers (1 and 5)
  const released = await input.releaseAll('v1');
  assert.equal(released.released, 2);
  const lastTouch = srv.recordedTouches[srv.recordedTouches.length - 1];
  assert.equal(lastTouch.touches.length, 2);
  assert.ok(lastTouch.touches.every(t => t.pressure === 0));

  // Second releaseAll is a clean no-op
  const second = await input.releaseAll('v1');
  assert.equal(second.released, 0);

  client.close();
  await srv.close();
});
